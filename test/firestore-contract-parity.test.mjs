// @lane hygiene
/**
 * firestore-contract-parity.test.mjs — the CLIENT ↔ firestore.rules contracts that nothing guarded.
 *
 * WHY THIS FILE EXISTS. This app's real architecture is hand-maintained cross-file contracts held
 * together by hygiene tests (doc stamps, SW asset lists, CSP meta parity, surname parity, payday
 * parity, card-header parity, colour parity). Nearly every defect found in the v18.9x reviews was a
 * contract that had NO guard yet. Three such contracts run between the client and firestore.rules —
 * two of them already documented in CLAUDE.md with a "remember to update the allowlist" note, which
 * is exactly the kind of instruction a test should be enforcing instead of a human.
 *
 * These are STATIC checks: they read both sources and compare. No emulator, so they run in
 * `npm test` (test:hygiene) rather than the emulator-gated `npm run test:rules`. That matters — the
 * rules suite proves the rules behave as written; this proves the rules were written to match what
 * the client actually sends, which is a different failure and a much quieter one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { NAV_GUIDES, NAV_LIVE_TRAINS } from '../nav-destinations.js';
import { PILL_TYPES } from '../admin-shift-types.js';
import { OTHER_FLAVOURS, composeOtherValue } from '../other-day.js';
import { OPEN_META } from '../operations-reports.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT  = new URL('./', REPO_ROOT_URL);
const read  = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const RULES = read('firestore.rules');
/** Every root-level JS module (where the client-side halves of these contracts live). */
const APP_JS = readdirSync(new URL('./', ROOT))
    .filter(f => f.endsWith('.js') && !f.endsWith('.test.js'))
    .map(f => read(f))
    .join('\n');

// ── 1. Analytics counter ids ────────────────────────────────────────────────────────────────────
// The QUIETEST of the three. analytics writes are fire-and-forget (`.catch(() => {})` in
// firebase-client.js), so an id the rules don't allow isn't an error anyone sees — the counter
// simply never increments, and the Usage card under-reports for as long as nobody notices. The ids
// live in three places: the rules allowlist, the recordUsage() call sites, and OPEN_META.
test('every analytics id the client can write is allowed by firestore.rules', () => {
    const m = RULES.match(/function pvCountIds\(\) \{\s*return \[([\s\S]*?)\];/);
    assert.ok(m, 'analytics counts allowlist (`pvCountIds`) not found in firestore.rules — has the rule been reshaped?');
    // …and it must be what the pv_ rule actually consults, or this compares the client with a list
    // nothing reads.
    assert.match(RULES, /\.addedKeys\(\)\.hasOnly\(pvCountIds\(\)\)/,
        'the pv_ rule no longer checks the ids a write adds against pvCountIds()');
    assert.match(RULES, /\.changedKeys\(\)\.hasOnly\(pvCountIds\(\)\)/,
        'the pv_ rule no longer checks the ids a write changes against pvCountIds()');
    const allowed = new Set([...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]));
    // …and every allowed id has its `is int` line. The page ids are GENERATED into the list
    // (generate-copies.mjs, rules-page-ids) but the type lines are not, so a page added through
    // scripts/app-pages.mjs was allowed with any value — and a string zeroes that page's bar.
    const typed = new Set([...RULES.matchAll(/request\.resource\.data\.counts(?:\.([a-z]+)|\['([a-z-]+)'\])\s+is int/g)]
        .map(x => x[1] ?? x[2]));
    assert.deepEqual([...allowed].filter(id => !typed.has(id)), [],
        'pvCountIds() ids with no `is int` line in the pv_ rule — any value type is accepted for them');

    // Page views: the id each coordinator passes to recordUsage() — or, for a page that starts through page-start.js,
    // to `startPage({ page: … })`, whose session step records the view under that id (`recordUsage(spec.page, …)`).
    assert.match(read('page-start.js'), /recordUsage\(spec\.page, member\)/, 'page-start.js no longer counts the view under the page id it was given');
    const pageIds = new Set([...APP_JS.matchAll(/recordUsage\('([a-z-]+)'|\bstartPage\(\{\s*page:\s*'([a-z-]+)'/g)].map(x => x[1] ?? x[2]));
    assert.ok(pageIds.size >= 6, `expected the six page ids, found ${pageIds.size}`);

    // Document/guide opens: the card's own render map is the authoritative list of open ids — IMPORTED, since
    // its guide rows are built from NAV_GUIDES (16 Dec 2026), which no reading of its source text could list.
    const openIds = new Set(Object.keys(OPEN_META));
    assert.ok(openIds.size >= 8, `expected the three documents and five guides in OPEN_META, found ${openIds.size}`);

    const clientIds = new Set([...pageIds, ...openIds]);
    const missing = [...clientIds].filter(id => !allowed.has(id)).sort();
    assert.deepEqual(missing, [],
        'ids the client writes but firestore.rules rejects — the write fails SILENTLY (fire-and-forget), so the counter just stops');

    // The reverse direction too: a leftover id in the rules is dead allowlist surface, and usually
    // means a counter was renamed on the client and the rule kept the old spelling. Removing one is
    // safe whenever this fails: the list judges only what a write adds or changes, so the key the
    // month's document still holds stops nothing (until 10 Nov 2026 it refused every later page view
    // for the rest of the month).
    const stale = [...allowed].filter(id => !clientIds.has(id)).sort();
    assert.deepEqual(stale, [],
        'ids allowed by firestore.rules that no client code writes — stale allowlist entries; remove them from pvCountIds() and their `is int` lines');
});

// The guide open ids have a FOURTH home — NAV_GUIDES in nav-destinations.js, whose ids nav-panel.js
// stamps on the links it draws. A guide added there without an `openId` renders a perfectly good link that counts nothing,
// which is the quietest failure of the lot: the bar is simply absent, and an absent bar reads as
// "nobody opens it". (This is the same shape as tips-content.test.mjs's missing-key case, where the
// `?` button is inert rather than broken.) Until v19.95 the handler matched the href instead, and
// two of the four guides had no branch at all — so the group answered a narrower question than its
// heading claimed for five months.
test('every guide in the nav drawer has an open counter, and every guide counter is emitted', () => {
    // The list, imported (nav-destinations.js); the TEMPLATE that stamps it on the link is nav-panel-markup.js's,
    // and the click handler that reads it back is nav-panel.js's (the drawer's split, 25 Nov 2026).
    const NAV = read('nav-panel-markup.js');
    const NAV_HANDLER = read('nav-panel.js');
    // FIVE since v20.05 (Rangers & Rovers). The literal is the tripwire — it is what forces a
    // sixth guide through this test rather than past it, which is how the openId, OPEN_META and
    // firestore.rules ends get wired at the same time instead of one release apart.
    assert.equal(NAV_GUIDES.length, 5, `expected the five guides, found ${NAV_GUIDES.length}`);
    const navIds = new Set();
    for (const guide of NAV_GUIDES) {
        assert.match(guide.openId ?? '', /^guide-[a-z-]+$/, `a NAV_GUIDES entry has no openId, so opening it counts nothing: ${guide.url}`);
        navIds.add(guide.openId);
    }

    // OPEN_META's guide rows ARE NAV_GUIDES (operations-reports.js builds them from it), and operations-reports.test.mjs
    // holds each row to its guide, both ways — so they are not compared again here.

    // …and the handler must read the id off the element rather than guessing it from the href.
    // `'./paycalc-guide.html'.includes('staff-guide.html')` is TRUE, so a substring test would count the
    // Pay Calculator Guide as the Staff Guide and both bars would still look plausible.
    assert.match(NAV, /data-open-id="\$\{g\.openId\}"/,
        'the guide link no longer carries data-open-id — the open counter has lost its id source');
    assert.doesNotMatch(NAV + NAV_HANDLER, /_href\.includes\('(guide|fip)/,
        'guide open ids must not be matched from the href — see the substring trap above');
});

// The Live Trains links (20 Dec 2026) carry the same contract as a guide: an openId on the entry, allowed by the rules
// (the first test, through OPEN_META), and — being links to sites the app does not control — an https address.
// FOUR is the tripwire, as FIVE is for the guides: a fifth link comes through here with its counter wired.
test('every Live Trains link has its own open counter and an https address', () => {
    assert.equal(NAV_LIVE_TRAINS.length, 4, `expected the four Live Trains links, found ${NAV_LIVE_TRAINS.length}`);
    const ids = NAV_LIVE_TRAINS.map(l => l.openId);
    for (const link of NAV_LIVE_TRAINS) {
        assert.match(link.openId ?? '', /^live-[a-z-]+$/, `a Live Trains link has no openId, so opening it counts nothing: ${link.url}`);
        assert.match(link.url, /^https:\/\/[a-z0-9.-]+\//, `a Live Trains link is not https: ${link.url}`);
        assert.ok(link.label && link.sub, `a Live Trains link has no title or no line saying what it answers: ${link.url}`);
        // Title Case, like every other title in the drawer — "Marylebone Board", never "Marylebone board" (owner, 20 Dec 2026).
        assert.ok(link.label.split(' ').every(word => /^[A-Z0-9&]/.test(word)), `a Live Trains title is not in Title Case: ${link.label}`);
    }
    assert.equal(new Set(ids).size, ids.length, 'two Live Trains links share one counter, so neither count means anything');
});

// The rules file's ONE maintained answer to "when did this last change" is its "Last swept" line,
// and the 0.10 doc-stamp check does not cover the file, so the line is kept by hand. It read v24.56
// while changes labelled v25.06 and v25.18 landed beneath it (whole-app fix, 10 Nov 2026), and it read
// 11 Dec 2026 while three changes labelled only by DATE (12 and 16 Dec) landed beneath it (whole-app
// check, 18 Dec 2026). So it refuses a sweep line older than any version OR "D Mon YYYY" date the file
// cites. It cannot see a change nobody labelled.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE_RE = new RegExp(`\\b(\\d{1,2}) (${MONTHS.join('|')})[a-z]* (20\\d{2})\\b`, 'g');
/** @param {RegExpMatchArray} m  a DATE_RE match @returns {number} sortable yyyymmdd */
const dateRank = m => Number(m[3]) * 10000 + (MONTHS.indexOf(m[2]) + 1) * 100 + Number(m[1]);

test('the firestore.rules sweep line is not older than any version or date the file cites', () => {
    const line = RULES.match(/^\/\/ Last swept ([^\n]*)/m)?.[1];
    assert.ok(line, 'the "// Last swept" line was not found in firestore.rules');
    const vRank = (/** @type {RegExpMatchArray} */ m) => Number(m[1]) * 100 + Number(m[2]);
    // Each stamp: how to find it on the sweep line, how to find it in the file, and how to rank one.
    const STAMPS = [
        { what: 'version', onLine: /\bv(\d+)\.(\d{2})\b/, inFile: /\bv(\d{2})\.(\d{2})\b/g, rank: vRank,
            missing: 'the "// Last swept" line must carry its version, "vNN.NN"' },
        { what: 'date', onLine: new RegExp(DATE_RE.source), inFile: DATE_RE, rank: dateRank,
            missing: 'the "// Last swept" line must open with its date, "D Mon YYYY"' },
    ];
    for (const { what, onLine, inFile, rank, missing } of STAMPS) {
        const swept = line.match(onLine);
        assert.ok(swept, missing);
        const newer = [...new Set([...RULES.matchAll(inFile)].filter(m => rank(m) > rank(swept)).map(m => m[0]))];
        assert.deepEqual(newer, [],
            `firestore.rules cites ${newer.join(', ')} but its "Last swept" line says ${swept[0]} — re-read the file `
            + `against its comments and restamp that line (a newer ${what})`);
    }
});

// ── 2. The "Other" day-family value grammar ─────────────────────────────────────────────────────
// The rules restate OTHER_FLAVOURS (other-day.js) as a literal alternation. Until 3 Dec 2026 this test
// compared the two lists; `npm run generate:copies` (scripts/generate-copies.mjs → rules-other-flavours)
// now WRITES the alternation from OTHER_FLAVOURS, and generated-copies.test.mjs fails a stale file. What
// stays is the RULE the copy served, read independently of the generator: every value the client's own
// composer writes is one the rules' whole pattern accepts — the flavour, the RDW marker and the times,
// which no generator owns — and the pattern is not so loose that it accepts a flavour nobody composes.
// (A seventh flavour composed fine on the client and was REJECTED by the rules, as a permission error
// that reads like a claim problem; this family gained Union at v18.56 and Meeting at v18.61.)
test('every Other-family value the client composes is accepted by the firestore.rules value pattern', () => {
    const rm = RULES.match(/data\.type == 'other'\s*&&\s*request\.resource\.data\.value\.matches\('([^']+)'\)/);
    assert.ok(rm, 'the Other-family value pattern was not found in firestore.rules');
    // Rules `matches()` is a whole-string match.
    const accepts = (/** @type {string} */ v) => new RegExp(`^(?:${rm[1]})$`).test(v);
    const flavours = Object.keys(OTHER_FLAVOURS);
    assert.ok(flavours.length >= 6, `expected the Other flavours, found ${flavours.join(',')}`);
    const refused = [];
    for (const flavour of flavours)
        for (const rdwTicked of [false, true])
            for (const [start, end] of [['', ''], ['09:00', '17:00'], ['22:00', '06:30']]) {
                const { value, error } = composeOtherValue({ flavour, rdwTicked, start, end });
                assert.ok(value, `composeOtherValue refused ${flavour} ${start}-${end}: ${error}`);
                if (!accepts(value)) refused.push(value);
            }
    assert.deepEqual(refused, [], 'values the client composes but firestore.rules rejects — every save of them fails');
    assert.ok(!accepts('XYZ') && !accepts('TRG 99:99-17:00'), 'the rules accept an Other value no composer writes — the pattern has gone loose');
});

// ── 3. Override types the client can create ─────────────────────────────────────────────────────
// PILL_TYPES is the single authoritative pill list (CLAUDE.md). `spare_shift` is the documented
// special case: it lives in the Other submenu but keeps its own type. Every type the client can
// produce must be creatable under the rules, or the save fails with a permission error that looks
// like an auth problem.
test('every override type the client can create is permitted by firestore.rules', () => {
    const pillTypes = [...PILL_TYPES];   // the module's own list, imported rather than read as text
    assert.ok(pillTypes.length >= 5, `expected the pill list, found ${pillTypes.join(',')}`);

    const rt = RULES.match(/request\.resource\.data\.type in \[([\s\S]*?)\]/);
    assert.ok(rt, 'the creatable override-type list was not found in firestore.rules');
    const ruleTypes = new Set([...rt[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1]));

    // spare_shift is written by the Other submenu rather than a top-level pill (v15.57), so it is
    // creatable without appearing in PILL_TYPES.
    const clientTypes = [...new Set([...pillTypes, 'spare_shift'])].sort();
    const missing = clientTypes.filter(t => !ruleTypes.has(t));
    assert.deepEqual(missing, [],
        'override types the client can create but firestore.rules rejects — every save of that type fails');
});

// ── An Other Staff record's email (owner, 12 Dec 2026) ─────────────────────────────────────────
// Only an Other Staff login may save an address that is not Chiltern's. The rules carry two copies
// of client facts for it: the any-domain pattern, which must be `isValidEmail()`'s (or the client
// offers a save the rules refuse, or refuses one they would take), and the names, which
// generate:copies writes from teamMembers (generated-copies.test.mjs holds that list current).
test('the rules accept any domain only for an Other Staff record, with isValidEmail\'s own shape and the client\'s cap', async () => {
    const { teamMembers, isOtherStaff } = await import('../roster-data.js');
    const { CONTACT_EMAIL_MAX } = await import('../email-utils.js');
    const block = RULES.match(/match \/staffContact\/\{memberName\} \{([\s\S]*?)\n {4}\}/);
    assert.ok(block, 'the staffContact block was not found in firestore.rules');
    assert.match(block[1], /memberName in otherStaffNames\(\) &&\s*request\.resource\.data\.workEmail\.matches\('\^' \+ emailLocal\(\) \+ '@' \+ emailDomain\(\) \+ '\$'\)/,
        'the any-domain branch is no longer `memberName in otherStaffNames()` and the joined shape — has it been reshaped?');
    assert.match(block[1], /workEmail\.matches\('\(\?i\)\^' \+ emailLocal\(\) \+ '@chilternrailways/, 'the Chiltern branch no longer uses emailLocal()');
    const part = (/** @type {string} */ fn) => {
        const m = RULES.match(new RegExp(`function ${fn}\\(\\) \\{\\s*return "([^"]+)";`));
        assert.ok(m, `${fn}() was not found in firestore.rules`);
        return m[1].replace(/\\\\/g, '\\');
    };
    const client = read('email-utils.js').match(/export function isValidEmail\(v\) \{\s*return \/(.+?)\/\.test\(v\);/);
    assert.ok(client, 'isValidEmail() was not found in email-utils.js');
    assert.equal(`^${part('emailLocal')}@${part('emailDomain')}$`, client[1], 'the rules\' email shape differs from isValidEmail()');
    const cap = block[1].match(/workEmail\.size\(\) <= (\d+)/);
    assert.ok(cap, 'the staffContact size cap was not found');
    assert.equal(Number(cap[1]), CONTACT_EMAIL_MAX, 'the rules\' size cap differs from CONTACT_EMAIL_MAX');
    const names = RULES.match(/function otherStaffNames\(\) \{\s*return \[([^\]]*)\];/);
    assert.ok(names, 'otherStaffNames() was not found in firestore.rules');
    assert.deepEqual([...names[1].matchAll(/'([^']+)'/g)].map(x => x[1]).sort(),
        teamMembers.filter(isOtherStaff).map(t => t.name).sort(), 'otherStaffNames() is not the Other Staff rows — run npm run generate:copies');
});

// The screens ask ONE decision (an outside review, 12 Dec 2026): neither calls the validators that make it.
test('Settings and Operations decide a saved email only through contactEmailProblem', () => {
    for (const f of ['settings-app.js', 'operations-accounts.js']) {
        const src = read(f);
        assert.match(src, /contactEmailProblem\(/, `${f} no longer asks contactEmailProblem`);
        assert.doesNotMatch(src, /\b(isValidEmail|isChilternWorkEmail)\(/, `${f} decides an email itself again`);
    }
});
