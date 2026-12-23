// @lane hygiene
/**
 * welcome-email-parity.test.mjs — the welcome email five times over, kept as ONE email.
 * Run: node scripts/run-tests.mjs test/welcome-email-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * `.claude/skills/new-starter/` holds the welcome email five times. `welcome-email.html` is the
 * general template: a `{{GRADE}}` slot and three either/or blocks (the opening, What it does, and the
 * Pay Calculator section). The other four are ready-made copies with those choices already made, one
 * for each grade a colleague signs in under, so that everybody in a grade is sent the same email
 * (owner: the CEA's 8 Nov 2026, the supervisor's and the Dispatcher's 11 Nov 2026, Other Staff's
 * 24 Nov 2026, when the staff PIN those colleagues used gave way to a login of their own).
 *
 * The copies are only worth having if they ARE the same email. A correction made in one file and
 * not the others is a colleague told something the rest were not, and five hand-kept copies
 * of 200 lines drift. Until 25 Nov 2026 this file BUILT each copy from the general template and
 * failed when a hand-kept one differed. `npm run generate:copies` (scripts/generate-copies.mjs →
 * `welcome-emails`) now WRITES each copy that way, below its own hand-written header, and
 * generated-copies.test.mjs fails a copy that is not what it would write. What stays here are the
 * RULES the copies follow, read from the files as they are — so a bug in the generator cannot pass
 * for a current copy.
 *
 * ── THE PAY CALCULATOR SECTION IS THE APP'S ANSWER, NOT THIS FILE'S ─────────────────────────────
 *
 * Which section a grade gets is read from `gradeForRole` (roster-data.js), the question the Pay
 * Calculator asks before it shows a figure: a grade it has rates for gets "it works for you", any
 * other gets "it will not work for you yet". When Dispatcher rates are added this fails on the
 * Dispatcher copy, which is the point: that email would otherwise go on telling Dispatchers to
 * ignore a calculator that now works for them.
 *
 * ── OTHER STAFF HAVE NO ROSTER OF THEIR OWN ─────────────────────────────────────────────────────
 *
 * An Other Staff login (`isOtherStaff`, roster-data.js) sees everyone's roster, read-only, and nothing
 * of a member's own: no leave to record, no Pay Calculator in its menu (auth-policy.js → `otherStaff`).
 * So its copy takes the OTHER STAFF opening and What it does, drops section 4 whole, and is pinned
 * below never to say "your roster", offer to record leave or name the calculator.
 *
 * ── NO STAFF PIN ────────────────────────────────────────────────────────────────────────────────
 *
 * Section 5, "The staff PIN", and its `{{STAFF_PIN}}` box went with the PIN (owner, 23 Nov 2026):
 * only a member's own sign-in opens the app. So no file may carry that box, its placeholder or the
 * words that sent a reader to it, and the placeholder test below no longer expects it. Nor the line
 * that sign-in was needed only "to record annual leave or an absence, or to use the Pay Calculator":
 * true while the PIN showed the roster to anybody, and now a reader's reason to think they need not. A failure
 * here never prints a four-digit run (`masked`), as when the box held one.
 *
 * ── IT FITS A PHONE ─────────────────────────────────────────────────────────────────────────────
 *
 * The card used to be a fixed 600px, so a phone's mail app shrank the whole email to fit and its
 * 16px text came out at about 10px (owner, 11 Nov 2026). It is fluid now: 100% wide, capped at
 * 600px. Classic Outlook on Windows ignores the cap, so a wrapper only Outlook reads holds it at
 * 600px there. What is pinned here is what keeps it so: nothing fixed wider than the narrowest
 * phone, the card's own width 100%, and Outlook's wrapper around it. The big one-word box, the
 * password, may wrap, because a surname is one word and the longest on the roster do not fit a
 * small phone in 28px type. This reads the source. The fit itself was measured in a browser, at 320
 * to 412px with the longest surname, when the card was made fluid; it is not re-run.
 *
 * ── IT IS SATIN'S ───────────────────────────────────────────────────────────────────────────────
 *
 * A mail app reads no stylesheet, so every colour in the emails is a token typed out as hex, and nothing
 * failed when the app moved on: Satin 1.1 left them on the old rules (owner, 22 Dec 2026). So each colour is worked
 * out here from shared.css and compared, and each size, corner and line height is held to
 * SATIN_DESIGN_LANGUAGE.md §6.13.
 *
 * A Satin colour can still be the WRONG one: an Early drawn in Late's blue passes a palette. So the last test holds each
 * coloured thing to its meaning (owner, 23 Dec 2026) — a day in the example week to its kind's colour, emoji and word,
 * and a row, a section or a note to the page or status it names. The email had lost nearly all its colour with every
 * value in it still Satin's, which is what that test is for.
 *
 * ── WHAT IT CANNOT SEE ──────────────────────────────────────────────────────────────────────────
 *
 * Whether the wording is RIGHT, only that the five copies agree. The header comments, which differ
 * by design. How a real mail app draws any of it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { CONFIG, gradeForRole, shiftBadgeParts } from '../roster-data.js';
import { WELCOME_TEMPLATE as GENERAL, WELCOME_COPIES as COPIES, OTHER_STAFF } from '../scripts/generate-copies.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const DIR = new URL('./.claude/skills/new-starter/', REPO_ROOT_URL);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, DIR), 'utf8');

/** What the reader sees: comments out, spacing collapsed. Tags and inline styles stay, because the
 *  copies must LOOK the same as well as say the same. */
const visible = (/** @type {string} */ html) =>
    html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\s+/g, ' ').trim();

/** Never print a PIN: mask any run of exactly four digits in a snippet bound for the log. */
const masked = (/** @type {string} */ s) => s.replace(/\b\d{4}\b/g, '####');

/** The placeholders the reader would see, sorted and de-duplicated. */
const placeholders = (/** @type {string} */ html) =>
    [...new Set(visible(html).match(/\{\{[A-Z_]+\}\}/g) || [])].sort();

test('every ready-made copy is registered with the generator, and each is for a grade the sign-in list offers', () => {
    // A fifth copy dropped into the folder would otherwise drift with nothing checking it.
    const onDisk = readdirSync(DIR).filter(f => /^welcome-email-.+\.html$/.test(f)).sort();
    assert.deepEqual(onDisk, Object.keys(COPIES).sort(),
        'every welcome-email-*.html in .claude/skills/new-starter/ needs a row in WELCOME_COPIES (scripts/generate-copies.mjs)');
    // The email says "choose <grade>". A label the list does not show sends somebody looking for it.
    for (const [file, grade] of Object.entries(COPIES)) {
        assert.ok(CONFIG.GRADE_ORDER.includes(grade),
            `${file} tells its reader to choose "${grade}", which the sign-in list does not offer`);
    }
});

test('the Pay Calculator section follows the app: the copy for a grade without rates says so', () => {
    // A guard on the generator's choices, read from the copy as written, so it cannot pass by building the wrong thing.
    // The wording is the general template's own: VARIANT A's first sentence, and VARIANT B's.
    for (const [file, grade] of Object.entries(COPIES)) {
        const text = visible(read(file));
        if (grade === OTHER_STAFF) continue;   // no section at all: the next test
        const works = text.includes('so it works for you');
        const doesNot = text.includes('The Pay Calculator will not work for you yet.');
        assert.ok(works !== doesNot, `${file} should carry exactly one of the two Pay Calculator sections`);
        assert.equal(works, gradeForRole(grade) !== null,
            `${file}: the Pay Calculator ${gradeForRole(grade) ? 'has' : 'has no'} ${grade} rates ` +
            `(gradeForRole), so its email must say it ${gradeForRole(grade) ? 'works' : 'does not work yet'}`);
    }
});

test('the Other Staff copy promises nothing a login without a roster cannot do', () => {
    // A guard on the generator's choices as much as on the copy: read from the file as written. These are the general template's own words for the things such a login lacks.
    const file = Object.keys(COPIES).find(f => COPIES[/** @type {keyof typeof COPIES} */ (f)] === OTHER_STAFF);
    assert.ok(file, 'there should be an Other Staff copy');
    const text = visible(read(/** @type {string} */ (file)));
    for (const [what, re] of /** @type {const} */ ([
        ['"your roster"', /your roster/i],
        ['recording leave or an absence', /Record annual leave/],
        ['the Pay Calculator', /Pay Calculator/],
    ])) assert.doesNotMatch(text, re, `${file} offers ${what}, which an Other Staff login does not have`);
    assert.match(text, /The station&rsquo;s roster/, `${file} should say what it does show: the station's roster`);
});

test('no file carries the staff PIN — its section, its box, its placeholder or its link (retired 23 Nov 2026)', () => {
    for (const file of [GENERAL, ...Object.keys(COPIES)]) {
        const seen = visible(read(file));
        for (const [what, re] of /** @type {const} */ ([
            ['the PIN section or box', /staff PIN/i],
            ['the PIN placeholder', /\{\{STAFF_PIN\}\}/],
            ['the PIN link', /Use the staff PIN instead/i],
            ['the PIN-era sign-in line', /signed in to record annual leave/i],
        ])) {
            // Never print what matched: masked, as when the box could hold the digits.
            const m = seen.match(re);
            assert.equal(m, null, `${file} still carries ${what}: …${m ? masked(seen.slice(Math.max(0, m.index - 60), m.index + 60)) : ''}…`);
        }
    }
});
/** The narrowest phone still in use. Nothing in the email may be fixed wider than this. */
const PHONE = 320;

test('the card fits a phone, and classic Outlook still gets 600px, in all five files', () => {
    for (const file of [GENERAL, ...Object.keys(COPIES)]) {
        const raw = read(file);
        const seen = visible(raw);   // what every mail app but classic Outlook reads
        // The card: as wide as the screen, and never wider than 600px.
        const cards = seen.match(/<table\b[^>]*max-width:600px[^>]*>/g) || [];
        assert.equal(cards.length, 1, `${file} should have one card capped at max-width:600px`);
        assert.match(cards[0], /[";]width:100%;/,
            `${file}: the card's own width must be 100%, or a phone shrinks the whole email to fit it`);
        // Nothing else fixed wider than a phone: a CSS width in px, or a width attribute that the
        // element's own CSS does not replace with 100% (the card keeps width="600" for mail apps
        // that ignore CSS, which then get the old fixed card rather than something worse).
        const tooWide = [
            ...[...seen.matchAll(/(?<![-\w])width:\s*(\d+)px/g)].filter(m => +m[1] > PHONE).map(m => m[0]),
            ...[...seen.matchAll(/<\w+\b[^>]*\swidth="(\d+)"[^>]*>/g)]
                .filter(m => +m[1] > PHONE && !/[";]width:100%;/.test(m[0])).map(m => `width="${m[1]}"`),
        ];
        assert.deepEqual(tooWide, [], `${file} has something fixed wider than a ${PHONE}px phone`);
        // Classic Outlook ignores max-width, so the card sits inside a table only Outlook reads.
        const mso = raw.match(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g) || [];
        // The example week inside it has Outlook's own row of seven cells, so the wrapper is the first and the last.
        const forOutlook = mso.join('');
        for (const tag of ['table', 'tr', 'td']) assert.equal(forOutlook.split(`<${tag}`).length, forOutlook.split(`</${tag}>`).length,
            `${file}: what only Outlook reads opens and closes a different number of <${tag}>s`);
        assert.match(mso[0], /<table\b[^>]*width="600"/, `${file}: Outlook's wrapper should hold the card at 600px`);
        assert.match(mso[mso.length - 1], /<\/td><\/tr><\/table>/, `${file}: Outlook's wrapper should close after the card`);
        const at = raw.search(/<table\b[^>]*max-width:600px/);   // the card's tag, not a header's mention
        assert.ok(raw.indexOf(mso[0]) < at && at < raw.lastIndexOf(mso[mso.length - 1]), `${file}: Outlook's wrapper should surround the card`);
        // The big one-word box may wrap when it must.
        for (const [label, slot] of [['password', '{{PASSWORD}}']]) {
            const box = seen.match(new RegExp(`<div\\b[^>]*>${slot.replace(/[{}]/g, '\\$&')}</div>`));
            assert.ok(box && box[0].includes('overflow-wrap:anywhere'),
                `${file}: the ${label} box must be allowed to wrap, or a long surname pushes the email off a phone`);
        }
    }
});

test('what is left to fill is exactly what each header lists', () => {
    // Read from each file's own header — its FILL IN list, one placeholder at the start of each entry — so a
    // header and its body cannot drift apart (whole-app check, 18 Dec 2026: this compared each body with a
    // hard-coded list and never read a header).
    const listed = (/** @type {string} */ html) => {
        const header = /^<!--[\s\S]*?-->/.exec(html)?.[0] ?? '';
        const fill = header.slice(header.indexOf('── FILL IN'));
        return [...new Set([...fill.matchAll(/^ {4}(\{\{[A-Z_]+\}\})/gm)].map(m => m[1]))].sort();
    };
    assert.deepEqual(placeholders(read(GENERAL)), ['{{FIRST_NAME}}', '{{GRADE}}', '{{PASSWORD}}', '{{ROSTER_NAME}}'],
        `${GENERAL} should leave its four placeholders, {{GRADE}} among them`);
    for (const file of [GENERAL, ...Object.keys(COPIES)]) {
        const html = read(file);
        assert.ok(listed(html).length >= 3, `${file}: its header's FILL IN list was not read`);
        // Fewer in the body means a copy filled in for somebody was saved over the template; more, a slot no
        // header tells the sender to fill.
        assert.deepEqual(placeholders(html.replace(/^<!--[\s\S]*?-->/, '')), listed(html),
            `${file}: the placeholders left in the email are not the ones its header's FILL IN list names`);
    }
});

const sharedCss = readFileSync(new URL('./shared.css', REPO_ROOT_URL), 'utf8');

/** A token's value in OKLAB, from its `oklch(L% C Hdeg)` in shared.css. @param {string} token @returns {number[]} */
function labOf(token) {
    const m = sharedCss.match(new RegExp(`^\\s*${token}:\\s*oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)(?:deg)?\\)`, 'm'));
    assert.ok(m, `${token} is not a plain oklch() in shared.css any more: work its colour out another way here`);
    const h = +m[3] * Math.PI / 180;
    return [+m[1] / 100, +m[2] * Math.cos(h), +m[2] * Math.sin(h)];
}
/** OKLAB to sRGB, 0–255. @param {number[]} lab @returns {number[]} */
function rgbOf([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
        .map(c => Math.min(1, Math.max(0, c)))
        .map(c => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
}
/** `color-mix(in oklab, var(token) N%, white)`. @param {string} token @param {number} n */
const tint = (token, n) => rgbOf(labOf(token).map((v, i) => v * n / 100 + (i ? 0 : 1 - n / 100)));

/** Two tokens mixed in OKLAB: `color-mix(in oklab, var(a) N%, var(b))`. @param {string} a @param {number} n @param {string} b */
const mixed = (a, n, b) => rgbOf(labOf(a).map((v, i) => v * n / 100 + labOf(b)[i] * (1 - n / 100)));
/** Whether a typed hex is this colour, to a rounding. @param {string} hex @param {number[]} rgb */
const isColour = (hex, rgb) => rgb.every((c, i) => Math.abs(c - parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) <= 1);
/** The kinds of day the example week draws: the token of each, and its ink (§3.2). Rest is outlined, so it has neither. */
const LATE_INK = mixed('--blue-sky', 78, '--primary-blue');
/** @type {Record<string, { k: string, ink: number[] }>} */
const KINDS = {
    'badge-early': { k: '--orange', ink: rgbOf(labOf('--orange-text')) },
    'badge-late':  { k: '--blue-sky', ink: LATE_INK },
    'badge-al':    { k: '--al', ink: rgbOf(labOf('--al-text')) },
    'badge-rdw':   { k: '--rdw', ink: rgbOf(labOf('--rdw-text')) },
};

test('every colour, size, corner and line height is Satin\'s, in all five files', () => {
    const navy = '--primary-blue';
    const muted = +(sharedCss.match(/--on-navy-muted:\s*rgba\(255, 255, 255, ([\d.]+)\)/)?.[1] ?? NaN);
    /** @type {Record<string, number[]>} */
    const palette = {
        'white': [255, 255, 255],
        ...Object.fromEntries([navy, '--text-dark', '--text-mid', '--surface', '--border-light', '--border-mid', '--orange-text',
            '--al-text', '--rdw-text', '--accent-gold', '--success-text']
            .map(t => [t, rgbOf(labOf(t))])),
        ...Object.fromEntries([4, 5, 7, 13].map(n => [`navy ${n}%`, tint(navy, n)])),
        ...Object.fromEntries([['--orange', 10], ['--orange', 40], ['--green', 10], ['--green', 38],
            ...['--orange', '--blue-sky', '--al', '--rdw', '--accent-gold', '--green', '--indigo'].flatMap(t => [[t, 16], [t, 46]])]
            .map(([t, n]) => [`${t} ${n}%`, tint(/** @type {string} */ (t), /** @type {number} */ (n))])),
        'Late\'s ink': LATE_INK,
        '--on-navy-muted over navy': rgbOf(labOf(navy)).map(c => c * (1 - muted) + 255 * muted),
        'the button\'s dark-mode ring (§6.13)': [0x4a, 0x6a, 0x8c],
    };
    const isSatin = (/** @type {string} */ hex) => Object.values(palette).some(rgb =>
        rgb.every((c, i) => Math.abs(c - parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) <= 1));
    for (const file of [GENERAL, ...Object.keys(COPIES)]) {
        // The template keeps some of its choices inside comments; its own header is the first comment, and only that goes.
        const html = read(file).replace(/^<!--[\s\S]*?-->/, '');
        const found = (/** @type {RegExp} */ re) => [...new Set([...html.matchAll(re)].map(m => m[1].trim()))];
        const colours = found(/(#[0-9a-f]{3,8})\b/gi).filter(c => !/^#\d+$/.test(c) || c.length === 7);
        assert.ok(colours.length > 10, `${file}: its colours were not read`);
        assert.deepEqual(colours.filter(c => c.length !== 7 || !isSatin(c)), [],
            `${file} has a colour that is no token or recipe in SATIN_DESIGN_LANGUAGE.md §6.13 (as shared.css has it now)`);
        for (const [what, re, allowed] of /** @type {const} */ ([
            ['font size', /font-size:([^;"]+)/g, ['1px', '11px', '12px', '13px', '14px', '15px', '16px', '18px', '24px']],
            ['weight', /font-weight:([^;"]+)/g, ['600', '700']],
            ['corner', /border-radius:([^;"]+)/g, ['24px 24px 0 0', '14px', '12px', '10px', '7px']],
        ])) assert.deepEqual(found(re).filter(v => !(/** @type {readonly string[]} */ (allowed)).includes(v)), [],
            `${file} has a ${what} that is not one of §6.13's`);
        // Words that run to a second line run at 1.4; a title, the password, or a day's word and times (11 and 12px/600) is
        // one line, set closer.
        for (const m of html.matchAll(/font-size:(\d+)px;line-height:([\d.]+);(?![^"]*font-weight:700)(?!font-weight:600;color:#\w{6};(?:padding:2px|white-space:nowrap))/g)) {
            if (m[1] !== '16') assert.equal(m[2], '1.4', `${file}: ${m[1]}px words are set at ${m[2]}, and Satin's reading line is 1.4`);
        }
    }
});

test('every coloured thing wears the colour of what it means, in all five files', () => {
    const navyTile = [tint('--primary-blue', 5), tint('--primary-blue', 13)];
    const tile = (/** @type {string} */ t) => [tint(t, 16), tint(t, 46)];
    /** Each row, section and device the email names, and the page (or none, the navy tile) its tile stands for. */
    const TILES = {
        '📅': tile('--accent-gold'), '🏖️': tile('--al'), '👥': tile('--blue-sky'), '💷': tile('--green'), '⚙️': tile('--indigo'),
        '📋': navyTile, '📘': navyTile, '📲': navyTile, '🗂️': navyTile, '📱': navyTile, '🍎': navyTile, '💻': navyTile,
    };
    for (const file of [GENERAL, ...Object.keys(COPIES)]) {
        const html = read(file).replace(/^<!--[\s\S]*?-->/, '');
        // ── the example week, day by day: what the app itself would call each one
        const days = [...html.matchAll(/<!-- (\w{3}): ([^,]+?)(, with today's ring)? -->([\s\S]*?)<\/div><!--\[if mso\]>/g)];
        assert.deepEqual(days.map(d => d[1]), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], `${file}: the example week is not a week`);
        assert.deepEqual(days.filter(d => d[3]).length, 1, `${file}: one day of the example week is today`);
        for (const [, name, word, today, cell] of days) {
            const times = [...cell.matchAll(/>(\d\d:\d\d)</g)].map(m => m[1]);
            const code = { Rest: 'RD', AL: 'AL', RDW: 'RDW' }[word] ?? times.join('-');
            const badge = shiftBadgeParts(code);
            assert.ok(cell.includes(`>${badge.word}<`), `${file}, ${name}: ${code} is "${badge.word}" in the app`);
            const box = /background:(#\w{6});border:(\d)px solid (#\w{6});border-radius:10px/.exec(cell);
            assert.ok(box, `${file}, ${name}: its tile was not read`);
            const ink = /font-weight:600;color:(#\w{6});padding:2px/.exec(cell)?.[1] ?? '#000000';
            const kind = KINDS[badge.cls];
            // Rest is outlined, on the sheet's own paper, and says no emoji: the month's own cell.
            const fill = kind ? tint(kind.k, 16) : rgbOf(labOf('--surface'));
            const edge = today ? rgbOf(labOf('--accent-gold')) : kind ? tint(kind.k, 46) : rgbOf(labOf('--border-mid'));
            assert.ok(isColour(box[1], fill), `${file}, ${name}: ${word}'s fill is ${box[1]}, not its kind's`);
            assert.ok(isColour(box[3], edge), `${file}, ${name}: its edge is ${box[3]}, not ${today ? "today's gold" : `${word}'s`}`);
            assert.equal(box[2], today ? '2' : '1', `${file}, ${name}: a ring for today and a hairline for the rest`);
            assert.ok(isColour(ink, kind ? kind.ink : rgbOf(labOf('--text-mid'))), `${file}, ${name}: ${word} is written in ${ink}`);
            assert.equal(cell.includes(badge.emoji), Boolean(kind), `${file}, ${name}: ${badge.emoji} is ${word}'s mark in the app`);
        }
        // ── the tiles
        const seen = [...html.matchAll(/background:(#\w{6});border:1px solid (#\w{6});border-radius:10px;font-size:16px;line-height:1\.3;">([^<]+)</g)];
        assert.ok(seen.length >= 9, `${file}: its tiles were not read`);
        for (const [, fill, edge, emoji] of seen) {
            const want = TILES[/** @type {keyof typeof TILES} */ (emoji)];
            assert.ok(want, `${file}: ${emoji} has no meaning recorded here, so nobody has said what colour it should be`);
            assert.ok(isColour(fill, want[0]) && isColour(edge, want[1]), `${file}: ${emoji} is on ${fill}/${edge}, not its own page's colour`);
        }
        // ── the notes: a warning says ⚠ in orange, good news ✓ in green
        for (const [what, mark, token, edge, ink] of /** @type {const} */ ([
            ['a warning', '&#9888;', '--orange', 40, '--orange-text'], ['good news', '&#10003;', '--green', 38, '--success-text'],
        ])) {
            const boxes = [...html.matchAll(new RegExp(`background:(#\\w{6});border:1px solid (#\\w{6});border-radius:10px;">\\s*<tr><td[^>]*>\\s*<strong style="color:(#\\w{6});">${mark}`, 'g'))];
            assert.ok(boxes.length, `${file} has no box for ${what}, or not in the form this reads`);
            for (const b of boxes) assert.ok(isColour(b[1], tint(token, 10)) && isColour(b[2], tint(token, edge)) && isColour(b[3], rgbOf(labOf(ink))),
                `${file}: ${what} is drawn in ${b.slice(1, 4).join(' ')}`);
        }
    }
});
