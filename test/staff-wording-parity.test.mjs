// @lane hygiene
/**
 * staff-wording-parity.test.mjs — the words staff read are spelt one way: UK English throughout
 * (owner, 3 Nov 2026), and RDW has one name on screen, "Rest Day Working" (17 Nov 2026).
 * Run: node scripts/run-tests.mjs test/staff-wording-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * Three rules of one kind — a spelling refused in every file staff are served, with comments stripped
 * so a header may quote what it forbids — in one file with one reader and one comment stripper
 * (they were uk-english-parity and rdw-term-parity; 1 Dec 2026; the third, dates, times and a calm
 * tone, joined on 20 Dec 2026). app-name-parity.test.mjs is another of the kind and keeps its own file.
 *
 * ═══ 1. UK ENGLISH ════════════════════════════════════════════════════════════════════════════
 *
 * ── WHY THIS IS A GATE AND NOT JUST A CONVENTION ────────────────────────────────────────────────
 *
 * The owner asked for UK English "when communicating with me and throughout the app". Measured that
 * day, the app already was: every page, guide, notification and the text of all 27 PDFs in the Link Designer
 * 26 pack held no American spelling. The only American forms were a handful of developer comments
 * and one console message, all corrected in the same commit. So this gate does not fix anything; it
 * keeps a property that has so far held only because nobody broke it. A wording rule with no gate
 * drifts (app-name-parity.test.mjs has the history), and this is the drift most likely to arrive
 * by accident, since most tools and much code-adjacent writing default to American spelling.
 *
 * ── WHAT IT CAN AND CANNOT SEE ──────────────────────────────────────────────────────────────────
 *
 * It reads SOURCE with comments stripped: the copy staff see is in markup and string literals, and
 * a comment is free to quote an API or a browser's own message. It flags only words that are
 * American spellings and NOTHING ELSE in this codebase — no platform or library defines them as a
 * name. That is why `color` and `center` are not on the list (CSS defines both, as a property and
 * a value), nor `math` (Python's module), `program` (correct in UK English for software), `toward`
 * (both are UK English) or `license` (the verb is spelt so in UK English too). `behavior` IS a
 * platform name (`scrollIntoView({ behavior })`, `scroll-behavior`), so it is checked only where
 * it cannot be one: not followed by a colon and not part of a hyphenated property.
 * Copy assembled from parts at runtime, a word this list does not know, and the rendered page are
 * outside it. It is a floor, not a proof.
 *
 * ═══ 2. "REST DAY WORKING" ════════════════════════════════════════════════════════════════════
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * RDW was spelt two ways (review, 17 Nov 2026). "Rest Day Worked" was on the Calendar's legend, its
 * day panel and Team Week, on Admin's Saved Changes and in the Pay Calculator's glossary.
 * "Rest Day Working" was on the Pay Calculator's own row — the one that decides where a member types
 * the hours — on Admin's Sunday pill and in the Pay Calculator Guide.
 *
 * A colleague matching a payslip line ("RDW 1.25") to the app should meet ONE name for it. "Rest Day
 * Working" is the railway's own term and the one the Pay Calculator row already used, so it is the
 * one kept. Surfaces written in sentence case ("Rest day"; "Annual Leave" is a name, as the owner writes it) write "Rest day working".
 *
 * ── WHAT IT READS, AND WHAT IT LEAVES ALONE ─────────────────────────────────────────────────────
 *
 * Every file served from the root (.html, .js, .css), with comments stripped, as
 * app-name-parity.test.mjs does. It forbids the old LABEL: "Rest Day Worked" or "Rest day worked"
 * with a capital R, or "rest day worked" in brackets or after a dash. Lower-case prose — "a rest day
 * worked is paid at a different rate" — is an ordinary English noun phrase, and is left alone.
 *
 * Not functions/: the one use there is the roster-import prompt's vocabulary, read by a model, and
 * no push notification names RDW. Copy assembled at runtime from parts is beyond a source scan; the
 * anchors below pin the surfaces that matter by name.
 *
 * ═══ 3. 3 NOVEMBER 2026, 17:15, AND NO EXCLAMATION MARKS ══════════════════════════════════════
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * CLAUDE.md names this file as the guard of "UK English — British spelling, 3 November 2026 dates,
 * 24-hour times", and staff-copy.md asks for a calm tone with no exclamation marks. Until the hygiene
 * audit of 20 Dec 2026 the file checked spelling only: "November 3, 2026", "6:30 PM" and "Saved!"
 * typed into admin.html all passed, while "favorite color" in the same spot failed. The formatters
 * were already held to en-GB (the locale rules in block 1); a date or time WRITTEN OUT in copy was not.
 *
 * ── WHAT IT REFUSES, IN THE SAME FILES AND WITH THE SAME COMMENT STRIPPER AS BLOCK 1 ───────────
 *
 *   - a month-first date: "November 3, 2026", "Nov 3, 2026", "Nov. 3", "January 1st";
 *   - a 12-hour time: "6:30 PM", "6pm", "6:30am", "5.15pm", "515pm", "6 p.m.";
 *   - an exclamation mark ending a word of copy: "Saved!", "<p>Done!</p>", aria-label="Try again!".
 *
 * ── WHAT IT LEAVES ALONE, BY CONSTRUCTION RATHER THAN BY A LIST ────────────────────────────────
 *
 *   - CODE'S `!`: an exclamation mark counts only straight after a letter, digit or closing quote and
 *     straight before a space, a quote, a tag or the end, which is where a sentence ends. `!x`, `!==`,
 *     `a != b`, `<!doctype html>`, `red !important`, Python's `{x!r}` and a regex class `[a-z!/]` have
 *     a different neighbour on one side or the other.
 *   - A PATTERN: a date phrase written straight after the regex escape `\b` is something a script is
 *     LOOKING FOR in somebody else's text (the Links 26 tooling's `\b(January 1st)\b` finds the start
 *     day in Chiltern's own wording), and `\b` cannot occur in copy.
 *   - AN INPUT EXAMPLE OF A 12-HOUR TIME: Find a train reads "5.15pm" and "after 9am" because customers
 *     say them, so its tips teach those forms. A 12-hour time is spared inside quotation marks (“…”,
 *     &ldquo;…&rdquo;: what a customer says) or in a sentence that tells the reader what to TYPE (the
 *     word type/typed/typing earlier in the same sentence, on the same line). Anything the app
 *     itself STATES as a time stays refused.
 *   - guide-index.js: GENERATED from the guide pages (scripts/generate-guide-index.mjs), which this scan
 *     reads with their quotation marks intact. The index keeps the words and drops the punctuation,
 *     so it cannot carry the quotation that spares the guide's own sentence. The test checks that it
 *     is still generated, so the exemption cannot outlive its reason.
 *
 * Measured on 20 Dec 2026: no date and no exclamation mark in copy broke the rule, and one 12-hour time
 * fell outside both constructions — Find a train's tip "It reads a date too … such as Oxford 26 December
 * 10am" (trains-tips.js), an input example whose sentence says "reads", not "type", and has no quotation
 * marks. It is in OWNER_TO_DECIDE below rather than in a wider construction ("reads" would also spare
 * "the panel reads 6pm", which is the app stating a time). That list is a RATCHET: it fails the day an
 * entry no longer occurs, or no longer breaks the rule, so it can only shrink. Quoting the example, or
 * writing it as 10:00, empties it.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { TYPES } from '../admin-shift-types.js';
import { shiftWords } from '../shift-words.js';
import { GLOSSARY } from '../glossary.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

// ═══ 1. UK ENGLISH ═══════════════════════════════════════════════════════════════════════════════

/** American spellings with a UK form, none of them a name any API in this codebase defines. Each
 *  entry is a whole word with its own endings, because a shared ending list cannot know that UK
 *  English also writes "enrolled", "travelling" is the UK form of "traveling", and so on. */
const US_ONLY = [
    'favorites?', 'favor(?:s|ed|ing)?', 'honor(?:s|ed|ing|able)?', 'labor(?:s|ed)?', 'neighbor(?:s|hood|hoods|ing)?',
    'humor(?:s|ed)?', 'rumor(?:s|ed)?', 'flavor(?:s|ed)?', 'theaters?', 'catalogs?', 'defenses?', 'offenses?',
    'canceled', 'canceling', 'cancelation', 'traveled', 'traveling', 'travelers?', 'labeled', 'labeling',
    'modeled', 'modeling', 'enrolls?', 'enrollments?', 'jewelry', 'aluminum', 'judgments?', 'acknowledgments?',
    'gray(?:s|ed|er|est|ish)?',
    // Two the audit walked through (test audit, 7 Nov 2026). `color` itself stays off — CSS defines
    // it — but no platform defines `colored` or `colorful`. `authorization` stays off too: it is the
    // HTTP header's own name (`Authorization: Bearer …`), as `unauthorized` is Firebase's error code.
    'color(?:ed|ing|ful|less|s)', 'authoriz(?:e|es|ed|ing)',
    // the -ize and -yze verbs; UK English writes -ise and -yse throughout this app
    '(?:organi|recogni|reali|customi|prioriti|summari|minimi|maximi|apologi|finali|optimi|standardi|analy'
        + '|initiali|personali|categori|emphasi|memori|utili|critici|synthesi)z(?:e|es|ed|ing|ation|ations|er|ers)',
];
/** A word after `.`, `$`, `#` or `-` is a name, not copy: `dataset.initialized`, `--ease-emphasized`. */
const US_RE = new RegExp(`(?<![.$#-])\\b(?:${US_ONLY.join('|')})\\b`, 'gi');
/** `behavior` as a WORD, never as the platform's name for it (an object key, a CSS property). */
const BEHAVIOR_RE = /(?<![-\w$.`])behaviors?\b(?!\s*:)(?![-`])/gi;
/** A US locale handed to a formatter writes dates month-first and times on the 12-hour clock. */
const LOCALE_RE = /\b(?:toLocale\w*|DateTimeFormat|NumberFormat|Collator|PluralRules|RelativeTimeFormat|ListFormat)\(\s*(['"`])en-US\1/g;
/** NO locale at all is the same defect on any phone set to US English — the device's own locale is
 *  used — and passed until the test audit (7 Nov 2026): `new Date().toLocaleTimeString()` reads
 *  "2:05:00 PM" in this very container. Empty brackets, or `undefined`/`[]` where the locale goes. */
const NO_LOCALE_RE = /\b(?:toLocale(?:Date|Time)?String|DateTimeFormat|NumberFormat)\(\s*(?:\)|undefined\b|\[\s*\])/g;
/** A language tag of US English on generated markup (a page, a deck's text run): spell-checkers and
 *  screen readers act on it. The decks carried one on every run until 3 Nov 2026 (deck-polish.py). */
const LANG_RE = /\b(?:lang|altLang|xml:lang)=\\?(['"])en-US\\?\1/g;

/** Strip comments — JS block and line, HTML, CSS, Python — so a comment may quote what it must
 *  (an API name, a browser's error text). The `//` rule spares `https://`, as app-name-parity does. */
function code(/** @type {string} */ src, /** @type {string} */ file) {
    // Blanked rather than removed, keeping their line breaks, so the line a failure names is the source's.
    const blank = (/** @type {string} */ c) => c.replace(/[^\n]/g, ' ');
    let s = src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/<!--[\s\S]*?-->/g, blank);
    if (file.endsWith('.py')) return s.replace(/(^|\s)#[^\n]*/g, '$1');
    return s.replace(/(^|[^:\\'"])\/\/[^\n]*/g, '$1 ');
}

const ROOT = new URL('.', REPO_ROOT_URL);
const list = (/** @type {string} */ dir, /** @type {RegExp} */ re) =>
    readdirSync(new URL(dir, ROOT)).filter(f => re.test(f) && !f.includes('.test.')).map(f => dir + f);
/** Everything staff see or receive: every served page, module, style sheet and the manifest; the
 *  Cloud Functions, which write notifications and messages; and the scripts that write the Link Designer
 *  26 pack's sheets and read-me. Test files are excluded: they must be able to name what they test. */
const FILES = [
    ...list('./', /\.(html|js|css)$/).filter(f => f !== './purify.es.mjs'),
    './manifest.json',
    ...list('./functions/', /\.js$/),
    ...list('./docs/links-26/tooling/', /\.(mjs|py)$/),
];

/** Every hit in one source, as "file:line  word". */
function hits(/** @type {string} */ file, /** @type {string} */ src) {
    const out = [];
    // NO_LOCALE_RE is about what the APP shows. The Links 26 tooling's bare `toLocaleString()` prints
    // a count of searched tables to the developer's own terminal, which is not copy anybody receives.
    const res = [US_RE, BEHAVIOR_RE, LOCALE_RE, LANG_RE, ...(file.startsWith('./docs/') ? [] : [NO_LOCALE_RE])];
    for (const re of res) for (const m of src.matchAll(re)) {
        out.push(`${file.replace(/^\.\//, '')}:${src.slice(0, m.index).split('\n').length}  "${m[0]}"`);
    }
    return out;
}

describe('the app speaks UK English', () => {
    test('the matcher catches what it should and spares the platform\'s own names', () => {
        // Guard the guard: a list that matched nothing would pass a page full of American spelling.
        assert.deepEqual(hits('x', 'Your favorite shift was canceled; we organized it').length, 3);
        assert.deepEqual(hits('x', 'the menu’s behavior on a phone').length, 1);
        assert.deepEqual(hits('x', 'd.toLocaleDateString("en-US", opts)').length, 1);
        assert.deepEqual(hits('x', '<a:rPr lang="en-US" sz="1400">').length, 1);
        // deck-polish.py's own detector names the tag it converts, inside a pattern: that is not a tag
        assert.deepEqual(hits('x', `US_LANG = re.compile(r'\\b(lang|altLang)="en-US"')`), []);
        assert.deepEqual(hits('x', "el.scrollIntoView({ behavior: 'smooth' }); html { scroll-behavior: auto }"), []);
        assert.deepEqual(hits('x', 'colour, behaviour, cancelled, organised, analyse, grey, favourite'), []);
        assert.deepEqual(hits('x', 'size, prize, seize, travelling, labelled, enrolled'), []);
        // The test audit's additions (7 Nov 2026), and the platform names beside them they must spare.
        assert.deepEqual(hits('x', 'a colored bar; not authorized to edit').length, 2);
        assert.deepEqual(hits('x', "headers: { Authorization: 'Bearer x' }; err.code === 'storage/unauthorized'; @media (forced-colors: active) { a { color: red } }"), []);
        assert.deepEqual(hits('x', 'p.textContent = new Date().toLocaleTimeString(); n.toLocaleString(undefined, o)').length, 2);
        assert.deepEqual(hits('x', "d.toLocaleTimeString('en-GB', { hour: '2-digit' }); n.toLocaleString('en-GB')"), []);
    });

    test('every page, and the offline page the service worker writes, declares UK English', () => {
        // lang="en" left the variety to the browser: British English spell-checks what staff type,
        // and picks the voice a screen reader uses, only when the page says en-GB (3 Nov 2026).
        const pages = FILES.filter(f => f.endsWith('.html'));
        assert.ok(pages.length > 10, `found only ${pages.length} pages`);
        const wrong = [...pages, './service-worker.js'].filter(f => !/<html lang="en-GB">/.test(read(f)));
        assert.deepEqual(wrong, [], 'each of these opens without <html lang="en-GB">:\n  ' + wrong.join('\n  '));
        assert.equal(JSON.parse(read('./manifest.json')).lang, 'en-GB', 'the manifest’s lang is not en-GB');
    });

    test('no American spelling in anything staff see or receive', () => {
        assert.ok(FILES.length > 100, `read only ${FILES.length} files — the guard is checking almost nothing`);
        const offenders = FILES.flatMap(f => hits(f, code(read(f), f)));
        assert.deepEqual(offenders, [],
            'the app is written in UK English (owner, 3 Nov 2026; CLAUDE.md → How to work with the\n' +
            'owner): colour, behaviour, cancelled, organise, analyse, grey, favourite, 3 November 2026,\n' +
            '24-hour times. A name a platform defines (CSS `color`) is not copy and is not on the list:\n  ' +
            offenders.join('\n  '));
    });
});

// ═══ 2. "REST DAY WORKING" ═══════════════════════════════════════════════════════════════════════

/** The old label, in each of the three shapes it took on screen. */
const OLD_LABEL = /\bRest\s+(?:Day|day)\s+(?:Worked|worked)\b|\(\s*rest\s+day\s+worked\s*\)|[—–]\s*rest\s+day\s+worked\b/g;

/** Every file served from the root — the RDW label is not in functions/ (the header says why). */
const SERVED = readdirSync(new URL('.', REPO_ROOT_URL))
    .filter(f => /\.(html|js|css)$/.test(f) && !f.includes('.test.') && f !== 'purify.es.mjs');

describe('RDW is "Rest Day Working" everywhere a colleague reads it', () => {
    test('the guard can see each shape of the old label, and leaves prose alone', () => {
        // Guard the guard: a pattern that matched nothing would pass every file forever.
        for (const s of ['Rest Day Worked', 'Rest day worked', 'Induction (rest day worked)', 'Training — rest day worked']) {
            assert.ok(s.match(OLD_LABEL), `the pattern misses ${JSON.stringify(s)}`);
        }
        for (const s of ['a rest day worked is paid at 1.25×', 'Rest Day Working', 'Rest day working hours']) {
            assert.equal(s.match(OLD_LABEL), null, `the pattern wrongly flags ${JSON.stringify(s)}`);
        }
    });

    test('no served file labels RDW "Rest Day Worked"', () => {
        /** @type {string[]} */
        const offenders = [];
        for (const f of SERVED) {
            const src = code(read('./' + f), f);
            for (const m of src.matchAll(OLD_LABEL)) {
                offenders.push(`${f}: "${m[0]}"`);
            }
        }
        assert.deepEqual(offenders, [],
            'RDW is "Rest Day Working" (or "Rest day working" in sentence case) — one name for one '
            + 'payslip line:\n  ' + offenders.join('\n  '));
    });

    test('the surfaces that name RDW use the one name', () => {
        assert.match(read('./index.html'), /id="legend-rdw"[^\n]*<span class="legend-text">Rest Day Working<\/span>/,
            'the Calendar legend');
        // The modules' own answers, asked by running them; the markup is read as text.
        assert.equal(TYPES.rdw.label, 'Rest Day Working', 'Admin\'s name for the type (Saved Changes, receipts)');
        assert.equal(shiftWords('RDW', null, false), 'Rest Day Working',
            'the Calendar day panel and Team Week View (shift-words.js)');
        assert.match(shiftWords('TRG RDW', null, false), / — Rest Day Working$/, 'an Other day worked on a rest day');
        assert.match(read('./paycalc.html'), /<div class="h-title"><span aria-hidden="true">💼<\/span> Rest Day Working<\/div>/,
            'the Pay Calculator row where the hours are typed');
        // The Pay Calculator's ? panel has no glossary row of its own now: the app's one glossary
        // (glossary.js) defines the word, and the panel ends with its link (28 Nov 2026).
        assert.equal(GLOSSARY.find(e => e.term === 'RDW')?.full, 'Rest Day Working', 'the app\'s glossary');
        // Sentence case, as the key writes "Rest or off day" ("Annual Leave" is a name, owner, 30 Nov 2026). Title case
        // also wrapped the label onto a third line and printed the Staff Guide on a third sheet
        // (e2e/print.spec.js), which has a few pixels to spare.
        assert.match(read('./staff-guide.html'), /<span class="badge-desc">Rest day working \(overtime\)<\/span>/,
            'the Staff Guide badge key');
    });
});

// ═══ 3. 3 NOVEMBER 2026, 17:15, AND NO EXCLAMATION MARKS ═════════════════════════════════════════

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?'
    + '|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
/** A month-first date — "November 3, 2026", "Nov. 3", "January 1st" — and not one written straight after
 *  a regex's `\b`, which is a pattern looking for the phrase rather than copy stating it (the header). */
const US_DATE_RE = new RegExp(`(?<!\\\\b\\(?)\\b${MONTH}\\.?[ \\t]+\\d{1,2}(?:st|nd|rd|th)?\\b(?![:.]?\\d)`, 'g');
/** A 12-hour time: "6:30 PM", "6pm", "6:30am", "5.15pm", "515pm", "6 p.m.". */
const H12_RE = /(?<![\w.:])\d{1,2}(?:[:.]?\d{2})?[ \t]?(?:[ap]m|[ap]\.m\.)(?!\w)/gi;
/** An exclamation mark ending a word of copy — after a letter, digit or closing quote and before a space,
 *  a quote, a tag or the end. Code's `!` (`!x`, `!==`, `<!doctype`, `{x!r}`, `[a-z!/]`) has another neighbour. */
const BANG_RE = /(?<=[\p{L}\p{N}’”"'])!(?=[\s'"`’”<]|$)/gu;

/** Is the 12-hour time at `at` an example of what a customer SAYS or the reader TYPES (the header)?
 *  Inside quotation marks, or in a sentence on the same line that says type, typed or typing. */
function isInputExample(/** @type {string} */ src, /** @type {number} */ at) {
    const before = src.slice(src.lastIndexOf('\n', at - 1) + 1, at);
    const opened = Math.max(before.lastIndexOf('“'), before.lastIndexOf('&ldquo;'));
    const closed = Math.max(before.lastIndexOf('”'), before.lastIndexOf('&rdquo;'));
    if (opened > closed) return true;
    const sentence = before.split(/[.!?](?=\s|<|$)/).pop() ?? '';
    return /\btyp(?:e|ed|ing)\b/i.test(sentence);
}

/** Copy that breaks a rule here and is the OWNER's to decide, each with the exact text it covers. Not a
 *  place to put a new hit: it only shrinks (the ratchet test below), and a hit belongs in the copy. */
const OWNER_TO_DECIDE = [
    {
        file: './trains-tips.js',
        text: 'Oxford 26 December 10am',
        why: 'an example of a date and time Find a train reads, unquoted, in a sentence that says "reads" — '
            + 'quote it (&ldquo;…&rdquo;) or write 10:00 and this entry goes (listed 20 Dec 2026)',
    },
];

/** Is the hit at `at` in `file` inside the text an OWNER_TO_DECIDE entry covers?
 *  @param {string} file @param {string} src @param {number} at */
const ownerToDecide = (file, src, at) => OWNER_TO_DECIDE.some(e => {
    if (e.file !== file) return false;
    for (let i = src.indexOf(e.text); i !== -1; i = src.indexOf(e.text, i + 1)) if (at >= i && at < i + e.text.length) return true;
    return false;
});

/** The generated search index, read through the guide pages it is generated from (the header). */
const GENERATED_INDEX = './guide-index.js';

/** Every month-first date, 12-hour time and exclamation mark in one comment-stripped source, as
 *  "file:line  match". @param {string} file @param {string} src */
function toneHits(file, src) {
    /** @type {string[]} */ const out = [];
    const at = (/** @type {number} */ i, /** @type {string} */ what) =>
        out.push(`${file.replace(/^\.\//, '')}:${src.slice(0, i).split('\n').length}  "${what}"`);
    for (const m of src.matchAll(US_DATE_RE)) at(m.index, m[0]);
    for (const m of src.matchAll(H12_RE)) if (!isInputExample(src, m.index) && !ownerToDecide(file, src, m.index)) at(m.index, m[0]);
    for (const m of src.matchAll(BANG_RE)) at(m.index, src.slice(Math.max(src.lastIndexOf('\n', m.index) + 1, m.index - 20), m.index + 1).trim());
    return out;
}

describe('dates are 3 November 2026, times are 17:15, and the copy is calm', () => {
    test('the matcher catches each form it refuses, and spares code, patterns and input examples', () => {
        // Guard the guard: each shape the audit typed into admin.html and saw pass (20 Dec 2026).
        for (const s of ['<p>Saved on November 3, 2026</p>', 'Nov 3, 2026', 'from Nov. 3', 'on January 1st',
            'at 6:30 PM', 'by 6pm', 'from 6:30am', 'after 5.15pm', 'at 515pm', 'at 6 p.m.',
            "'Saved!'", '<p>Done!</p>', 'aria-label="Try again!"', '`All set!`']) {
            assert.equal(toneHits('x', s).length, 1, `the matcher misses ${JSON.stringify(s)}`);
        }
        for (const s of ['3 November 2026', '17:15', 'Mon 3 Nov', 'November 2026', 'Dec 2026 change', 'at 06:30',
            'if (!ok && a !== b && c != d) {}', '<!doctype html>', '.a { color: red !important }',
            "f'{path}: {old!r} not found'", 'const isMarkup = (t) => /<[a-z!/]/i.test(t);',
            String.raw`re.compile(r'\b(January 1st)\b')`, 'const START = /\\b(January 1st)\\b/gi;',
            'Type a time like 17:15, 1715 or 5.15pm.', 'It answers for the day typed — <strong>after 9am</strong>',
            'customers ask, too: &ldquo;Banbury tomorrow after 9am&rdquo;', 'they ask for “the 5pm”',
            'i.e. 10 amps', 'spam', 'x = 12am_total']) {
            assert.deepEqual(toneHits('x', s), [], `the matcher wrongly flags ${JSON.stringify(s)}`);
        }
        // A quotation or a "type" earlier on the line, closed or ended before the time, spares nothing.
        assert.equal(toneHits('x', 'Say “yes”. Your shift starts at 6pm').length, 1);
        assert.equal(toneHits('x', 'Type your name. Your shift starts at 6pm').length, 1);
    });

    test('no month-first date, 12-hour time or exclamation mark in anything staff see or receive', () => {
        assert.match(read(GENERATED_INDEX).split('\n').slice(0, 3).join('\n'), /GENERATED by scripts\/generate-guide-index\.mjs/,
            'guide-index.js is no longer generated from the guide pages, so its exemption here has lost its reason');
        const offenders = FILES.filter(f => f !== GENERATED_INDEX).flatMap(f => toneHits(f, code(read(f), f)));
        assert.deepEqual(offenders, [],
            'the app writes dates day-first (3 November 2026), times on the 24-hour clock (17:15) and a calm\n' +
            'sentence with no exclamation mark (CLAUDE.md → How to work with the owner; staff-copy.md). An\n' +
            'example of what a customer says or types goes in quotation marks:\n  ' + offenders.join('\n  '));
    });

    test('the owner\'s list only shrinks: every entry still occurs, and still breaks the rule', () => {
        // A ratchet needs teeth in both directions (module-coverage-parity's allowlist has the history):
        // an entry left behind after the copy was fixed would spare the next hit typed in the same words.
        for (const e of OWNER_TO_DECIDE) {
            assert.ok(read(e.file).includes(e.text), `${e.file} no longer says "${e.text}" — remove its OWNER_TO_DECIDE entry`);
            assert.ok(toneHits('x', e.text).length > 0, `"${e.text}" no longer breaks a rule here — remove its OWNER_TO_DECIDE entry`);
            assert.ok(e.why.length > 40, `${e.file}: the entry needs its reason`);
        }
    });
});
