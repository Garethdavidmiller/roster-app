// @lane hygiene
/**
 * app-name-parity.test.mjs — "MYB" may name the STATION. It may never name the SOFTWARE.
 * Run: node scripts/run-tests.mjs test/app-name-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS IS A GATE AND NOT JUST A CONVENTION ────────────────────────────────────────────────
 *
 * CLAUDE.md has said the app's on-screen name is "Marylebone Roster" since v15.05. It was violated
 * twice, and neither was caught by review:
 *
 *   · `MYB Pay Calculator · Printed …` — the paycalc PRINT header, i.e. the one string that leaves
 *     the app on paper and gets handed to somebody.
 *   · `MYB member? Sign in instead` — on the Calendar's staff-PIN card, written v20.12 and caught
 *     by the owner reading the screenshot.
 *
 * A wording rule with no gate drifts, and this is the wording rule most likely to be reintroduced by
 * someone being helpful: "MYB" is genuinely how the station is spoken about all day.
 *
 * ── THE DISTINCTION THIS TEST EXISTS TO HOLD ────────────────────────────────────────────────────
 *
 * **`MYB` is Marylebone's three-letter station code**, and in that sense it is correct, expected and
 * already in the guides — "Chiltern Railways · MYB Station", the Railcard guide's "MYB mornings".
 * Those must NOT be flagged. A blanket "no MYB in copy" test would fire on them, acquire an
 * exemption list, and stop guarding anything — the failure mode this repo has written down more
 * than once.
 *
 * So the rule is scoped to what the letters NAME. `MYB` followed by a word denoting THIS SOFTWARE is
 * the violation; `MYB` followed by anything else is the station and is left alone. That needs no
 * exemption list, which is the property that makes it worth having.
 *
 * ── WHAT IT CANNOT SEE ──────────────────────────────────────────────────────────────────────────
 *
 * Copy assembled at runtime from parts, and copy in a product word this list does not know. It reads
 * source, not a rendered page. It is a floor, not a proof — but the floor covers both real defects.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { REDIRECT_PAGES } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/** Words that denote THIS SOFTWARE rather than the station. `MYB` before any of these is the app
 *  name; `MYB` before "Station", "staff", a route or nothing is the station code. `member` is here
 *  because "MYB member" means "a member of this app", which is the same mistake in a different
 *  grammar — and is the exact string the owner caught on the staff-PIN card. */
const PRODUCT_WORDS = ['Roster', 'Calendar', 'Pay Calculator', 'pay calculator', 'Paycalc', 'paycalc',
    'App', 'app', 'member', 'Member'];
// Case is the point for two of these (test audit, 7 Nov 2026, which found lowercase "MYB roster"
// passing). "Roster" and "Calendar" capitalised are this software's name; lowercase they are the
// STATION's — "your current MYB roster" (the archived Overtime form's words) means their rota at
// Marylebone, which is the station sense and correct. So those two stay case-sensitive
// and the case is pinned by the station-code test below. "pay calculator" names nothing but the tool.

const RE = new RegExp(`\\bMYB\\s+(?:${PRODUCT_WORDS.map(w => w.replace(/ /g, '\\s+')).join('|')})\\b`, 'g');

/** Strip comments — JS block, JS line, and HTML — so the RULE may state the thing it forbids, and so
 *  a file header explaining the convention is not itself a violation. This file is proof that
 *  matters: every paragraph above names the banned strings. */
// A PAGE'S BLOCK COMMENTS ARE ONLY INSIDE ITS <style> AND <script> (test audit, 22 Dec 2026). Every page's CSP <meta>
// names `https://*.googleapis.com`, and a bare block-comment pattern takes that slash-star for an opening: with a
// comment's close anywhere further down the page, everything between the two went unread. No app page had one, so
// only the three redirect stubs lost lines; the first inline comment on a page would have hidden most of it from
// this file, silently (proved by adding one after a refused line: the test stayed green).
const IS_PAGE = /^\s*<!DOCTYPE html>/i;
/** @param {string} html @param {(c: string) => string} [blank] */
const pageBlockComments = (html, blank = () => '') => html
    .replace(/(<(style|script)\b[^>]*>)([\s\S]*?)(?=<\/\2>)/gi, (_m, open, _tag, body) => open + body.replace(/\/\*[\s\S]*?\*\//g, blank));
function code(/** @type {string} */ src) {
    return (IS_PAGE.test(src) ? pageBlockComments(src, () => ' ') : src.replace(/\/\*[\s\S]*?\*\//g, ' '))
              .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')
              .replace(/<!--[\s\S]*?-->/g, ' ')
              // The ONE documented exception, removed STRUCTURALLY — by the attribute, not by a
              // list of files. The iOS home-screen label has ~12 usable characters, so "Marylebone
              // Roster" truncates on the icon to something nobody recognises. Scoped this way, the
              // exemption cannot widen: it covers exactly this meta and nothing else on the page,
              // and a second "MYB Roster" anywhere in the same file is still caught.
              .replace(/<meta[^>]*apple-mobile-web-app-title[^>]*>/g, ' ');
}

/** Everything served to a browser — and the Cloud Functions, which write the push notifications a
 *  member reads on a lock screen (test audit, 7 Nov 2026: a `'MYB Roster Huddle'` headline in
 *  functions/ passed, because only the root was read). Test files are excluded — they must be able
 *  to name the strings they assert about, exactly as this one does. */
const SERVED = [
    ...readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => /\.(html|js)$/.test(f)),
    ...readdirSync(new URL('./functions/', REPO_ROOT_URL)).filter(f => f.endsWith('.js')).map(f => `functions/${f}`),
].filter(f => !f.includes('.test.'));

describe('"MYB" never names the app', () => {
    // THE MANIFEST IS SERVED TOO, and was outside this guard until v22.13 — it filters on
    // `.html|.js`, so `manifest.json` was never read while carrying "MYB Roster" in BOTH `name`
    // and `short_name`. That is not a stray: `short_name` is the label under the icon on every
    // ANDROID home screen, i.e. the app named itself MYB on the primary platform, and CLAUDE.md
    // said MYB "survives only in the iOS apple-mobile-web-app-title meta and in comments" —
    // a sentence made false by a file the checker could not see.
    //
    // `short_name` is EXEMPT, structurally, by key. It is the same argument the iOS meta rests on:
    // a home-screen label truncates at ~12 characters, so "Marylebone Roster" arrives as something
    // nobody recognises. `name` has no such limit — it is the install prompt and the app-info
    // screen — so the rule applies to it in full.
    test('the manifest does not call the software MYB anything', () => {
        const m = JSON.parse(read('./manifest.json'));
        const { short_name: _exempt, ...rest } = m;
        const offenders = [];
        for (const [k, v] of Object.entries(rest)) {
            if (typeof v !== 'string') continue;
            for (const hit of v.matchAll(RE)) offenders.push(`manifest.json ${k}: "${hit[0]}"`);
        }
        assert.deepEqual(offenders, [],
            'MYB may name the STATION, never the SOFTWARE — short_name is the one exempt key');
        assert.match(m.short_name, /^MYB /,
            'if short_name stops needing the truncation exemption, drop it from this test too');
    });

    test('no served file calls the software MYB anything', () => {
        /** @type {string[]} */
        const offenders = [];
        for (const f of SERVED) {
            const src = code(read('./' + f));
            for (const m of src.matchAll(RE)) {
                const line = src.slice(0, m.index).split('\n').length;
                offenders.push(`${f}:${line}  "${m[0]}"`);
            }
        }
        assert.deepEqual(offenders, [],
            'the app is called "Marylebone Roster" on screen — "MYB" names the STATION, never the '
            + 'software (CLAUDE.md → staff-facing wording conventions):\n  ' + offenders.join('\n  '));
    });

    test('the STATION CODE is untouched — the guides still say MYB, and must', () => {
        // Guard the guard, and guard the distinction. If this ever fails, the rule above has been
        // broadened into the blanket version that would have people "correcting" a correct railway
        // station code out of an operational reference sheet.
        const guides = ['./staff-guide.html', './railcard-guide.html'].map(read).join('\n');
        assert.match(guides, /MYB Station/, 'the guide masthead lost the station code');
        assert.ok(/\bMYB\b/.test(code(read('./railcard-guide.html'))),
            'the railcard guide no longer uses the station code in its journey guidance');
    });

    test('the iOS home-screen title is the one place the app may be MYB', () => {
        // Deliberately exempt and worth stating: the home-screen label has ~12 usable characters, so
        // "Marylebone Roster" truncates to something unrecognisable on the icon.
        const idx = read('./index.html');
        assert.match(idx, /apple-mobile-web-app-title/,
            'the iOS home-screen title is gone — the icon label would fall back to the long name');
    });

    test('every tab title names its page first and the app last, so two tabs never read the same', () => {
        // Desktop audit, Nov 2026: eleven titles began "Marylebone Roster — …", so on a desktop with
        // several tabs open they truncated to the same words. The page's own name leads now, and the
        // app's name closes. The legacy redirect stubs say "moved" and are not pages anyone keeps open.
        const pages = readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => f.endsWith('.html') && !REDIRECT_PAGES.some(p => p.file === f));
        /** @type {Record<string, string>} */
        const titles = {};
        for (const f of pages) {
            const t = /<title>([^<]+)<\/title>/.exec(read('./' + f))?.[1]?.replace(/&amp;/g, '&');
            assert.ok(t, `${f} has no <title>`);
            assert.match(t, /^\S.* — Marylebone Roster$/, `${f}: "${t}" — the page's name first, then " — Marylebone Roster"`);
            titles[f] = t;
        }
        assert.equal(new Set(Object.values(titles)).size, pages.length, `two pages share a title: ${JSON.stringify(titles)}`);
        assert.ok(pages.length >= 14, `only ${pages.length} pages read — the app pages and the five guides should be here`);
    });

    test('every bug report names its page: "Marylebone Roster — <Page>"', () => {
        // Accuracy audit, 19 Dec 2026: the Calendar's About passed a bare 'Marylebone Roster', so its bug
        // reports arrived as "Bug Report — Marylebone Roster Version …" while every other page named itself.
        // Every initAboutLightbox call must pass an appLabel; a literal one must name the page.
        const calls = [];
        for (const f of SERVED.filter(f => !f.startsWith('functions/') && f.endsWith('.js') && f !== 'about-lightbox.js')) {
            const src = read('./' + f);
            for (const m of src.matchAll(/initAboutLightbox\(\s*\{([\s\S]*?)\}\s*\)/g)) {
                const label = /appLabel\s*:\s*('[^']*'|[A-Z_]+)/.exec(m[1])?.[1];
                assert.ok(label, `${f}: initAboutLightbox without an appLabel — its bug reports would not name the page`);
                calls.push(`${f}: ${label}`);
                if (label.startsWith("'")) assert.match(label, /^'Marylebone Roster — \S[^']*'$/, `${f}: ${label}`);
            }
        }
        assert.ok(calls.length >= 9, `only ${calls.length} About panels found: ${calls.join(' · ')}`);
        assert.match(read('./link-designer-orientation.js'), /LINKS_APP_LABEL = 'Marylebone Roster — Link Designer'/);
    });

    test('the pattern still catches both historical defects', () => {
        // Teeth, stated rather than assumed. Both strings shipped; a regex edit that stopped matching
        // them would leave this file passing for ever while guarding nothing.
        for (const shipped of ['MYB Pay Calculator · Printed 3 Jul 2026',
                               'MYB member? Sign in instead',
                               'Welcome to the MYB Roster app',
                               'Open the MYB pay calculator']) {
            RE.lastIndex = 0;
            assert.ok(RE.test(shipped), `the pattern no longer catches: ${shipped}`);
        }
        // ...and still lets the station code through — including the station's own rota, lowercase.
        for (const fine of ['Chiltern Railways · MYB Station',
                            'Typical MYB — Network-area journeys',
                            'trains from MYB to Banbury',
                            "Couldn't confirm your current MYB roster"]) {
            RE.lastIndex = 0;
            assert.equal(RE.test(fine), false, `the pattern wrongly flags the station code: ${fine}`);
        }
        // The scan reaches the notification copy, which is where the next one is likeliest to land.
        // …and a page is read past its CSP line, whatever comment follows (the note above `pageBlockComments`).
        const page = '<!DOCTYPE html><meta content="connect-src https://*.googleapis.com">\n<p>Welcome to the MYB Roster app</p>\n<style>/* a note */</style>';
        assert.equal([...code(page).matchAll(RE)].length, 1, 'the words between a page\'s CSP line and its first comment went unread');
        assert.equal([...code('<!DOCTYPE html><!-- the MYB Roster --><style>/* the MYB app */</style>').matchAll(RE)].length, 0, 'a page\'s comments are still not copy');
        for (const f of SERVED.filter(x => x.endsWith('.html'))) assert.match(read('./' + f), IS_PAGE, `${f} does not open with its doctype, so it is not read as a page`);
        assert.ok(SERVED.includes('functions/roster-parse-helpers.js') && SERVED.includes('functions/index.js'),
            'the Cloud Functions write push notifications and must be read');
    });
});
