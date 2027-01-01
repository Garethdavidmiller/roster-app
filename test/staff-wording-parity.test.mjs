// @lane hygiene
/**
 * staff-wording-parity.test.mjs — the words staff read are spelt one way: UK English throughout (owner, 3 Nov 2026), RDW
 * has one name on screen, "Rest Day Working", and a plain-English pass keeps the railway's own words.
 * Run: node scripts/run-tests.mjs test/staff-wording-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * Rules 1 to 3 refuse a spelling in every file staff are served; rule 4 REQUIRES a word. Comments are stripped, so a
 * header may quote what it forbids. A floor, not a proof: copy put together at runtime is outside it.
 *
 *   1. UK ENGLISH. It flags only words that are American spellings and NOTHING ELSE here: `color` and `center` are CSS's,
 *      `program`, `toward` and `license` (the verb) are UK English too. `behavior` is a platform name, so it is checked
 *      only where it cannot be one: not before a colon, nor in a hyphenated property.
 *
 *   2. "REST DAY WORKING". A colleague matching "RDW 1.25" on a payslip to the app meets ONE name for it, the railway's
 *      own; a surface in sentence case writes "Rest day working". The old LABEL is forbidden: "Rest Day Worked" with a
 *      capital R, or "rest day worked" in brackets or after a dash. In prose ("a rest day worked is paid at a different
 *      rate") it is an ordinary noun phrase. Not functions/: its one use is the import's vocabulary, read by a model.
 *
 *   3. 3 NOVEMBER 2026, 17:15, AND NO EXCLAMATION MARKS. Refused: a month-first date ("Nov 3, 2026", "January 1st"), a
 *      12-hour time ("6:30 PM", "515pm", "6 p.m."), an exclamation mark ending a word of copy. Left alone by construction,
 *      never by a list: CODE'S `!` has a different neighbour on one side (`!x`, `a != b`, `red !important`, `[a-z!/]`),
 *      and a date straight after the regex escape `\b` is a script LOOKING FOR somebody else's words.
 *   4. RAILWAY WORDS STAY (owner, 26 Dec 2026): one once simplified away, or matched to a payslip or a ticket.
 *   5. AN ABSENCE IS "ABSENT", NEVER "SICK" (the owner's decision, CLAUDE.md): the app does not know why somebody is off.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPES } from '../admin-shift-types.js';
import { shiftWords } from '../shift-words.js';
import { GLOSSARY } from '../glossary.js';
import { pageBlockComments } from './lib/source-scan.mjs';
import { lostFrom } from '../scripts/wording-lost.mjs';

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

/** A page: its HTML comments, and the block comments of its `<style>` and `<script>` (the reader's own note says why
 *  never the bare pattern). @param {string} html @param {(c: string) => string} blank */
const pageCode = (html, blank) => pageBlockComments(html.replace(/<!--[\s\S]*?-->/g, blank), blank);

/** Strip comments — JS block and line, HTML, CSS, Python — so a comment may quote what it must
 *  (an API name, a browser's error text). The `//` rule spares `https://`, as app-name-parity does. */
function code(/** @type {string} */ src, /** @type {string} */ file) {
    // Blanked rather than removed, keeping their line breaks, so the line a failure names is the source's.
    const blank = (/** @type {string} */ c) => c.replace(/[^\n]/g, ' ');
    if (file.endsWith('.html')) return pageCode(src, blank);
    let s = src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/<!--[\s\S]*?-->/g, blank);
    if (file.endsWith('.py')) return s.replace(/(^|\s)#[^\n]*/g, '$1');
    return s.replace(/(^|[^:\\'"])\/\/[^\n]*/g, '$1 ');
}

const ROOT = new URL('.', REPO_ROOT_URL);
const list = (/** @type {string} */ dir, /** @type {RegExp} */ re) =>
    readdirSync(new URL(dir, ROOT)).filter(f => re.test(f) && !f.includes('.test.')).map(f => dir + f);
/** Everything staff see or receive: every served page, module, style sheet and the manifest; the
 *  Cloud Functions, which write notifications and messages. Test files are excluded: they must be able to name what they test. */
const FILES = [
    ...list('./', /\.(html|js|css)$/).filter(f => f !== './purify.es.mjs'),
    './manifest.json',
    ...list('./functions/', /\.js$/),
];

/** Every hit in one source, as "file:line  word". */
function hits(/** @type {string} */ file, /** @type {string} */ src) {
    const out = [];
    const res = [US_RE, BEHAVIOR_RE, LOCALE_RE, LANG_RE, NO_LOCALE_RE];
    for (const re of res) for (const m of src.matchAll(re)) {
        out.push(`${file.replace(/^\.\//, '')}:${src.slice(0, m.index).split('\n').length}  "${m[0]}"`);
    }
    return out;
}

// `color` AND `center` ARE CSS'S OWN WORDS, so US_ONLY leaves them out, and that left the commonest American spelling of
// all free to reach a page: "What color is it" in a page's words, or 'Pick a color' set from a module, passed this
// file (test audit, 22 Dec 2026). They are read here where they can only be copy:
//   · a PAGE'S WORDS — its text and the attributes a person reads or hears, its scripts and styles left out;
//   · a MODULE'S PROSE — `color` after a word and a space, and before another word or the end of a phrase. A CSS
//     declaration (`transition: color 0.2s`), a property (`el.style.color`), a key (`{ color: x }`) and a variable
//     (`const color = …`) are none of those. `center` is not read in modules: 'top center' is a CSS value.
const PAGE_WORDS_RE = /\b(?:colors?|center(?:s|ed|ing)?)\b/gi;
const PROSE_COLOR_RE = /(?<![-.$#\w])(?<!\b(?:const|let|var|function|return|typeof|new|case|of|in) )(?<=[A-Za-z] )colors?\b(?= [A-Za-z]|[.?!,'"`<]|$)/gm;

/** The words a person reads or hears on a page: its text, and the attributes that are spoken or shown. */
function pageWords(/** @type {string} */ html) {
    const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
    const spoken = [...body.matchAll(/\b(?:aria-label|placeholder|alt|content|label)="([^"]*)"/g)].map(m => m[1]);
    return [body.replace(/<[^>]*>/g, ' '), ...spoken].join(' | ');
}

/** American `color` / `center` where it can only be copy, as "file  …words…". */
function proseHits(/** @type {string} */ file, /** @type {string} */ src) {
    const text = file.endsWith('.html') ? pageWords(src) : src;
    const re = file.endsWith('.html') ? PAGE_WORDS_RE : file.endsWith('.js') ? PROSE_COLOR_RE : null;
    if (!re) return [];
    return [...text.matchAll(re)].map(m => `${file.replace(/^\.\//, '')}  "…${text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 20).replace(/\s+/g, ' ')}…"`);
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
        // A page is read past its CSP line, whatever comment follows (the note above `pageCode`).
        const page = '<!DOCTYPE html><meta content="connect-src https://*.googleapis.com">\n<p>Your favorite shift</p>\n<style>/* a note */ a { color: red }</style>';
        assert.equal(hits('x.html', code(page, 'x.html')).length, 1, 'the words between a page\'s CSP line and its first comment went unread');
        assert.deepEqual(hits('x.html', code('<!-- a favorite --><style>/* organized */</style><p>fine</p>', 'x.html')), [], 'a page\'s comments are still not copy');
        // CSS's own two words, read only where they are copy.
        assert.equal(proseHits('x.html', '<p>What color is it</p><input placeholder="Pick a color"><p>in the center</p>').length, 3);
        assert.deepEqual(proseHits('x.html', '<style>.a { color: red; text-align: center }</style><p style="color:red" class="center">colour, centre</p><script>el.style.color = 1</script>'), []);
        assert.equal(proseHits('x.js', "el.textContent = 'Pick a color'; say(`the color of the day`); const t = 'Which colors?';").length, 3);
        assert.deepEqual(proseHits('x.js', "el.style.color = c; const color = 1; for (const color of list) {} s = 'transition: color 0.2s'; "
            + "o = { color: x, bg: 'background-color' }; s = 'border color-mix(in oklch, a, b)'; f(a, color); let color;"), []);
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
        const offenders = FILES.flatMap(f => [...hits(f, code(read(f), f)), ...proseHits(f, code(read(f), f))]);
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
        assert.equal(shiftWords('RDW'), 'Rest Day Working',
            'the Calendar day panel and Team Week View (shift-words.js)');
        for (const said of [shiftWords('TRG RDW'), shiftWords('TRG', true)]) assert.match(said, / — Rest Day Working$/, 'an Other day worked on a rest day, marked or by the roster');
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

/** Every month-first date, 12-hour time and exclamation mark in one comment-stripped source, as
 *  "file:line  match". @param {string} file @param {string} src */
function toneHits(file, src) {
    /** @type {string[]} */ const out = [];
    const at = (/** @type {number} */ i, /** @type {string} */ what) =>
        out.push(`${file.replace(/^\.\//, '')}:${src.slice(0, i).split('\n').length}  "${what}"`);
    for (const m of src.matchAll(US_DATE_RE)) at(m.index, m[0]);
    for (const m of src.matchAll(H12_RE)) at(m.index, m[0]);
    for (const m of src.matchAll(BANG_RE)) at(m.index, src.slice(Math.max(src.lastIndexOf('\n', m.index) + 1, m.index - 20), m.index + 1).trim());
    return out;
}

// AN ABSENCE IS "ABSENT", NEVER "SICK" OR "SICKNESS" (the owner's decision — CLAUDE.md: "Always ask Gareth before changing the
// absence icon"; staff-copy.md: the reason for an absence is never stored). It covers childcare and bereavement as well as
// being unwell, so a word that names an illness tells the reader's colleagues something the app does not know. `SICK`, an id
// or a class is not copy; guide-search.js lists the words a READER types into the guide's search, so it alone may name them.
const SICK_ON_PAGE = /\bsick(?:ness)?\b/gi;
const SICK_IN_MODULE = /\bsickness\b|(?<![-.$#\w])(?<!\b(?:const|let|var|function|return|typeof|new|case|of|in) )(?:(?<=[A-Za-z] )sick\b(?!-)|sick(?= [a-z]))/gi;
/** Words a reader types into a search, never shown. @type {Record<string, RegExp>} */
const TYPED = { 'nav-places.js': /\bwords: '[^']*'/g, 'glossary.js': /\balso: '[^']*'/g };
/** Copy that calls an absence sickness, in one served file. @param {string} file @param {string} src comments stripped */
const sickWords = (file, src) => (file.endsWith('.html') ? pageWords(src).match(SICK_ON_PAGE) : src.match(SICK_IN_MODULE)) ?? [];

describe('an absence is "Absent" on screen, never sickness', () => {
    test('the matcher sees the word as copy, and leaves ids, classes and the stored value alone', () => {
        assert.equal(sickWords('a.html', '<h2 id="sickCard">Record sickness</h2><b class="sick" aria-label="Sick">x</b>').length, 2);
        for (const s of ["'Record sickness'", "'Off sick today'", "'A sick day'"]) assert.equal(sickWords('a.js', s).length, 1, s);
        for (const s of ["value: 'SICK'.trim()", "byId('sickFrom')", "'al-preview sick-preview'", "type === 'sick'", 'const sick = tips;', "'.day.sick span'"]) assert.deepEqual(sickWords('a.js', s), [], s);
    });
    test('no page, tip or message calls an absence sickness', () => {
        const found = SERVED.filter(f => /\.(html|js)$/.test(f) && f !== 'guide-search.js')
            // …nor what a colleague TYPES to find it (`words` in nav-places.js, `also` in glossary.js): never drawn, and the titles beside it are read.
            .flatMap(f => sickWords(f, code(read('./' + f), f).replace(TYPED[f] ?? /(?!)/, '')).map(w => `${f}: "${w}"`));
        assert.deepEqual(found, [], 'the owner decided this word: ask Gareth before changing it');
    });
});

describe('dates are 3 November 2026, times are 17:15, and the copy is calm', () => {
    test('the matcher catches each form it refuses, and spares code and patterns', () => {
        // Guard the guard: each shape the audit typed into admin.html and saw pass (20 Dec 2026) — and a 12-hour
        // time quoted or offered as typing, which only the retired Trains page needed to spare.
        for (const s of ['<p>Saved on November 3, 2026</p>', 'Nov 3, 2026', 'from Nov. 3', 'on January 1st',
            'at 6:30 PM', 'by 6pm', 'from 6:30am', 'after 5.15pm', 'at 515pm', 'at 6 p.m.',
            "'Saved!'", '<p>Done!</p>', 'aria-label="Try again!"', '`All set!`',
            'Type a time like 17:15, 1715 or 5.15pm.', 'customers ask, too: &ldquo;Banbury tomorrow after 9am&rdquo;',
            'they ask for “the 5pm”', 'Say “yes”. Your shift starts at 6pm']) {
            assert.equal(toneHits('x', s).length, 1, `the matcher misses ${JSON.stringify(s)}`);
        }
        for (const s of ['3 November 2026', '17:15', 'Mon 3 Nov', 'November 2026', 'Dec 2026 change', 'at 06:30',
            'if (!ok && a !== b && c != d) {}', '<!doctype html>', '.a { color: red !important }',
            "f'{path}: {old!r} not found'", 'const isMarkup = (t) => /<[a-z!/]/i.test(t);',
            String.raw`re.compile(r'\b(January 1st)\b')`, 'const START = /\\b(January 1st)\\b/gi;',
            'i.e. 10 amps', 'spam', 'x = 12am_total']) {
            assert.deepEqual(toneHits('x', s), [], `the matcher wrongly flags ${JSON.stringify(s)}`);
        }
    });

    test('no month-first date, 12-hour time or exclamation mark in anything staff see or receive', () => {
        assert.ok(FILES.includes('./guide-index.js'), 'premise: the generated guide index is read with the rest');
        const offenders = FILES.flatMap(f => toneHits(f, code(read(f), f)));
        assert.deepEqual(offenders, [],
            'the app writes dates day-first (3 November 2026), times on the 24-hour clock (17:15) and a calm\n' +
            'sentence with no exclamation mark (CLAUDE.md → How to work with the owner; staff-copy.md):\n  '
            + offenders.join('\n  '));
    });
});

/** Rule 4. The word, and every surface that must say it. @type {ReadonlyArray<[string, string[]]>} */
const KEPT_WORDS = [
    ['gateline', ['nav-destinations.js', 'rangers-guide.html', 'railcard-guide.html']],
    ['cut-off', ['settings.html', 'settings-tips.js', 'staff-guide.html', 'index.html', 'paycalc-help.js', 'glossary.js']],
    ['Saturday six days before payday', ['settings-tips.js']],
    ['leave in lieu', ['admin-al-projection.js', 'admin-tips.js', 'christmas-leave.js', 'staff-guide.html']],
    ['base roster', ['admin-week-editor.js', 'calendar-al-lightbox.js', 'glossary.js']],
    ['rostered shift', ['paycalc.html', 'paycalc-help.js', 'paycalc-guide.html']],
    ['uncontracted', ['paycalc-help.js']],
    ['cover week', ['newlink-tips.js', 'links-selector-tips.js', 'glossary.js']],
    ['salary sacrifice', ['paycalc-guide.html']],
    ['undertaking</em>', ['fip-guide.html']],
    ['Flexi Season', ['railcard-guide.html']],
    ['Duo', ['railcard-guide.html']],
    ['wrong permissions', ['operations-account-setup.js', 'operations-tips.js']],
];

describe('a railway word is explained, never dropped', () => {
    for (const [word, files] of KEPT_WORDS) test(`"${word}" is still said on ${files.length === 1 ? files[0] : `${files.length} surfaces`}`, () => {
        for (const f of files) assert.ok(code(read(f), f).toLowerCase().includes(word.toLowerCase()),
            `${f} no longer says "${word}". Keep the word and explain it beside it (.claude/rules/staff-copy.md)`);
    });
});

describe('wording:lost names the word a plain-English pass took off a page', () => {
    const lost = (/** @type {string} */ f, /** @type {string} */ a, /** @type {string} */ b) => [...lostFrom(f, a, b).keys()];
    test('a script: v31.12 lost "Saturday", and the count of the days a figure', () => {
        assert.deepEqual(lost('x.js', "const a = 'On the <b>cut-off</b> Saturday, 6 days before payday';", '// Saturday\nconst a = `Before the cut-offs, ${n} days before payday`;'), ['on', 'saturday', '6']);
    });
    test('a page: v31.12 lost "cut-off"; a comment and a script are not words on the page', () => {
        assert.deepEqual(lost('x.html', '<p>A pay reminder on <em>cut-off</em> days</p>', '<!-- <b>cut-off</b> days --><script>"on"</script><p>A pay reminder before payday</p>'), ['on', 'cut-off', 'day']);
    });
    test('a word that moved, or changed only its plural, is not lost', () => {
        assert.deepEqual(lost('x.html', '<li>Two railway words</li>', '<li>A word here</li><li>two railways</li>'), []);
    });
    test('a label of one word, a number, and a word only a screen reader hears', () => {
        assert.deepEqual(lost('x.js', "b.textContent = 'Gateline'; b.id = 'platform';", "b.textContent = 'Entrance'; b.id = 'x';"), ['gateline']);
        assert.deepEqual(lost('x.html', '<button aria-label="Close the roster">Gateline</button><a>01632 960001</a>', '<button aria-label="Close">Entrance</button>'),
            ['the', 'roster', 'gateline', '01632', '960001']);
        assert.deepEqual(lost('x.js', "x = `<b aria-label=\"The turn\">Your turn</b>`;", "x = `<b aria-label=\"The turn\">Your day</b>`;"), ['turn'], 'gone from the page, though the label keeps it');
    });
    test('a word inside a template\'s ${…}, however deep; and code there is not a word', () => {
        assert.deepEqual(lost('x.js', "x = `Paid ${late ? `in ${n} days, after the cut-off` : 'at once'}, ${when(day)} on`;", 'x = `Paid ${n} days later, at once on`;'), ['in', 'after', 'the', 'cut-off']);
        assert.deepEqual(lost('x.js', "const q = /['\"`]/; const a = 'One gateline turn';", "const q = /['\"`]/; const a = 'One turn';"), ['gateline'], 'a quote in a regular expression opens nothing');
    });
    // THE COMMAND ITSELF, which the staff-copy rules ask for: git names a renamed file by its new name alone, so its words went unread and it
    // said “No word has gone from any page” (1 Jan 2027).
    test('the command names a word lost from a page changed in place, and from one renamed in the same change', () => {
        const dir = mkdtempSync(join(tmpdir(), 'wording-'));
        try {
            const git = (/** @type {string[]} */ ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' });
            const page = (/** @type {string} */ word) => `${'<p>The same long page on both sides</p>\n'.repeat(20)}<p>Wait at the ${word}</p>\n`;
            const run = () => execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/wording-lost.mjs', import.meta.url)), 'HEAD'], { cwd: dir, encoding: 'utf8' });
            git('init', '-q');
            writeFileSync(join(dir, 'one.html'), page('gateline'));
            git('add', '-A'); git('commit', '-q', '-m', 'a');
            assert.match(run(), /No word has gone/, 'premise: nothing has changed yet');
            writeFileSync(join(dir, 'one.html'), page('barrier'));
            assert.match(run(), /one\.html: gateline/);
            git('mv', 'one.html', 'two.html');
            assert.match(run(), /one\.html: [^\n]*gateline/);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
});
