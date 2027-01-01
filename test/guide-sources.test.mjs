// @lane hygiene
// guide-sources.test.mjs — structural guard for the GUIDE_SOURCES.md source register.
//
// The app enforces its CODE governance in CI; this test extends the same discipline to the
// OPERATIONAL-CONTENT register that backs the Railcard, FIP and Rangers guides (the v17.45 audit's
// "content assurance" gap). It parses the register table and fails the build if a high-risk
// row loses its source, its review dates, or its National/Local classification — so the
// register cannot silently rot back to "Verified <month>" with no per-section provenance.
//
// It is a STRUCTURAL guard, deliberately not a date-driven "review overdue" tripwire: a test
// that fails purely because today's date passed a Next-review month would break unrelated
// commits (a time bomb). The review cadence is a documented manual process (like the monthly
// notice cleanup) driven by the Next column — this test only guarantees that column exists and
// is coherent (Next strictly after Reviewed).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { PROVISIONAL_MARKERS } from '../scripts/guide-index-lib.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const SRC = readFileSync(new URL('./docs/GUIDE_SOURCES.md', REPO_ROOT_URL), 'utf8');

// `Draft` (v20.05) means RECORDED BUT NOT VERIFIED — the source is identified and the claim is
// written down, but nobody has read it at that source. It exists because the Rangers & Rovers guide
// had to be built from public summaries (the official pages are unreachable from this environment),
// and the alternative was worse in both directions: classify those rows `National` and the register
// certifies something nobody checked, or leave them out and the guide's riskiest claims have no rows
// at all. A named class makes the gap countable, and the test below makes it visible on the page.
// `Conflict` (v20.10) is the OTHER kind of not-settled, and collapsing the two would lose the whole
// point of naming either. `Draft` = we have not looked. `Conflict` = we looked, and the source is
// the problem — it contradicts itself, or another currently-published authoritative source. A
// Conflict row is BETTER evidence than a Draft one (somebody read the page) and is NOT closer to
// being resolved, because no amount of re-reading fixes a publisher's contradiction. Both must stay
// visibly provisional on the page; only the wording differs.
const CLASSES = new Set(['National', 'Local', 'Tip', 'Fact', 'Contact', 'Draft', 'Conflict']);

/* The classes a reader must be TOLD about, and the markers that satisfy each. The markers are NOT
 * interchangeable between classes: a Conflict wearing the draft marker would tell a staff member
 * "not checked yet" about a claim that HAS been checked and cannot be settled — the misreading that
 * sends them back to the same page for the same answer.
 *
 * CLAIM-LEVEL EVIDENCE (v20.37)
 * Each class lists the markers that satisfy it. It was one marker per class, which silently assumed
 * THE WHOLE CARD is the unit of uncertainty — and that assumption had a cost the Shakespeare
 * Explorer card was paying: one unresolved break-of-journey footnote forced `.rr-card--conflict`
 * onto the entire product, so its basic validity read as doubtful because of a secondary condition.
 *
 * A Conflict may therefore now be carried by a claim-level callout (`.rr-unresolved`) as well as by
 * a whole card. This is a GENERALISATION, not a relaxation: the citing element must still carry a
 * visible conflict marker of its own, and `.rr-unresolved` is a red, explicitly-worded block — it
 * is not a quieter way of saying the same thing. What it buys is that the confirmed claims beside
 * it stop inheriting its uncertainty.
 *
 * Draft keeps a single marker deliberately. Draft means nobody has read the source, which is a
 * statement about the whole product, not about one claim within it. */
// Markers that make a provisional claim VISIBLE, per class. The list is per-class rather than
// per-guide because the two guides express the same idea in their own idiom — the Rangers page
// tints a whole card (`rr-card--draft`) or a single callout (`rr-unresolved`); the Railcard page
// has only ever needed the claim-level form (`rc-unsourced`), and the FIP page's first Conflict (Vilnius–Riga,
// owner, 10 Nov 2026) is a claim-level callout too (`fip-unresolved`). What must not drift is the RULE:
// a Draft and a Conflict may never share a marker, in either dialect.
// THE LIST IS THE SEARCH INDEX'S OWN (scripts/guide-index-lib.mjs → PROVISIONAL_MARKERS), keyed here by the
// register's Class: one list, so a marker the guides police cannot be one the drawer's search does not read.
const PROVISIONAL = { Draft: PROVISIONAL_MARKERS.draft, Conflict: PROVISIONAL_MARKERS.conflict };
const COLS = ['ID', 'Guide', 'Section', 'Class', 'Reviewed', 'Next', 'Source'];

/** Table lines under "## Register" that are not the header, the separator or a seven-cell row: read by nothing.
 *  @type {string[]} */
const MALFORMED = [];

/**
 * Parse the register table under the "## Register" heading into row objects.
 * Only rows with the full 7-column shape are returned; the header and the
 * `|---|` separator are skipped, as is every other markdown table in the file.
 * @returns {Array<Record<string,string>>}
 */
function parseRegister() {
    const lines = SRC.split('\n');
    const start = lines.findIndex(l => l.trim() === '## Register');
    assert.ok(start !== -1, 'GUIDE_SOURCES.md must contain a "## Register" section');
    const rows = [];
    let sawHeader = false;
    for (let i = start + 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith('## ')) break;               // next section ends the register
        if (!line.startsWith('|')) continue;
        const cells = line.split('|').slice(1, -1).map(c => c.trim());
        if (cells[0] === 'ID') { sawHeader = true; continue; }   // header row
        if (/^-+$/.test(cells[0].replace(/[:\s]/g, '') || '-')) continue; // separator row
        if (cells.length !== COLS.length) {              // not a register data row: named, and failed below
            MALFORMED.push(`line ${i + 1}, ${cells.length} cells: ${line.slice(0, 90)}`);
            continue;
        }
        const row = {};
        COLS.forEach((c, idx) => { row[c] = cells[idx]; });
        rows.push(row);
    }
    assert.ok(sawHeader, 'the Register table header row was not found');
    return rows;
}

const rows = parseRegister();

test('register has a meaningful number of high-risk entries', () => {
    // Guards against the table being gutted to a stub. The audit named at least: railcards,
    // GroupSave, FIP allocation, FIP carrier acceptance, contacts, pay/tax.
    assert.ok(rows.length >= 15, `expected >= 15 register entries, found ${rows.length}`);
});

// A ROW OF THE WRONG SHAPE WAS DROPPED, NOT FAILED (test audit, 22 Dec 2026). The parser skips any table line
// that is not seven cells, which is how it steps over a stray table — and it stepped over a row whose Source
// cell had been deleted outright, and one with a stray "|" in its claim, just the same. On a guide whose rows
// need no block (paycalc) nothing else noticed: the row this file exists to keep sourced left the register
// and every test passed. The Register section holds one table; every line of it is a row.
test('every table line under Register is a seven-cell row — none is skipped for its shape', () => {
    assert.deepEqual(MALFORMED, [],
        'these register lines are not seven cells, so no check in this file reads them. A missing cell, or a "|" ' +
        'inside a claim (write it another way), drops the row from the register without a word');
});

test('every row has all seven columns filled', () => {
    for (const row of rows) {
        for (const col of COLS) {
            assert.ok(row[col] && row[col].length > 0, `row ${row.ID || '(no id)'} has an empty "${col}"`);
        }
    }
});

test('IDs are unique and slug-shaped', () => {
    const seen = new Set();
    for (const row of rows) {
        assert.match(row.ID, /^[a-z0-9-]+$/, `ID "${row.ID}" is not a lowercase slug`);
        assert.ok(!seen.has(row.ID), `duplicate ID "${row.ID}"`);
        seen.add(row.ID);
    }
});

test('every Class is one of the allowed values', () => {
    for (const row of rows) {
        assert.ok(CLASSES.has(row.Class), `row ${row.ID}: class "${row.Class}" is not one of ${[...CLASSES].join('/')}`);
    }
});

// The Guide column must be a known guide. Without this, a MISTYPED Guide value (e.g. "railcrd")
// would silently exempt a high-risk row from BOTH the block-anchoring requirement and orphan
// detection below (those checks only iterate the known guides) — reopening the exact
// "wrong claim, un-cross-referenced source" gap the linkage checks exist to close.
const GUIDES = new Set(['railcard', 'fip', 'paycalc', 'rangers']);
test('every Guide is one of the allowed guides', () => {
    for (const row of rows) {
        assert.ok(GUIDES.has(row.Guide), `row ${row.ID}: guide "${row.Guide}" is not one of ${[...GUIDES].join('/')}`);
    }
});

test('Reviewed and Next are YYYY-MM and Next is strictly after Reviewed', () => {
    for (const row of rows) {
        assert.match(row.Reviewed, /^\d{4}-\d{2}$/, `row ${row.ID}: Reviewed "${row.Reviewed}" is not YYYY-MM`);
        assert.match(row.Next, /^\d{4}-\d{2}$/, `row ${row.ID}: Next "${row.Next}" is not YYYY-MM`);
        const [ry, rm] = row.Reviewed.split('-').map(Number);
        const [ny, nm] = row.Next.split('-').map(Number);
        assert.ok(ny * 12 + nm > ry * 12 + rm, `row ${row.ID}: Next (${row.Next}) must be after Reviewed (${row.Reviewed})`);
        assert.ok(rm >= 1 && rm <= 12 && nm >= 1 && nm <= 12, `row ${row.ID}: month out of range`);
    }
});

test('every Source is a URL, a code: ref, or internal', () => {
    for (const row of rows) {
        const ok = /^https?:\/\/\S+$/.test(row.Source) || /^code:\S+$/.test(row.Source) || row.Source === 'internal';
        assert.ok(ok, `row ${row.ID}: Source "${row.Source}" is not an http(s) URL, code: ref, or "internal"`);
    }
});

// A per-country FIP row must cite THAT COUNTRY'S page, not the Europe landing page.
//
// This is the difference between a source register and a bibliography. Every one of these rows makes
// a specific, money-and-travel-relevant claim — a supplement in euros, which operators refuse FIP,
// whether a coupon covers a neighbouring territory. Cited to the landing page, a claim cannot be
// re-checked without re-deriving it from scratch, which is precisely the work the register exists to
// save. `fip-at` sat that way for a while: the facts were right and corroborated, but nobody could
// confirm them from the citation, and it was invisible because the generic "Source is a URL" check
// above passes a landing-page URL happily.
//
// Only ids of the form `fip-<cc>` are policed. The cross-cutting rows (`fip-eligibility`,
// `fip-journey-coupon`, `fip-carrier-accept`, `fip-contact`) describe the scheme rather than a
// country, and the landing page is genuinely their best source.
test('every per-country FIP row cites that country\'s own RDG page, not the landing page', () => {
    const countryRows = rows.filter(r => /^fip-[a-z]{2}$/.test(r.ID));
    assert.ok(countryRows.length >= 9,
        `expected the FIP guide's per-country rows to still be present, found ${countryRows.length}`);

    const offenders = countryRows
        .filter(r => !r.Source.includes('/europe-and-fip/countries/'))
        .map(r => `${r.ID} → ${r.Source}`);

    assert.deepEqual(offenders, [],
        'these per-country rows cite something other than their own country page:\n  ' +
        offenders.join('\n  ') +
        '\nFind the country page from https://www.raildeliverygroup.com/rst/europe-and-fip.html and ' +
        'cite it. Do NOT guess the numeric id — an unopened id reads as verified and can point at the ' +
        'wrong country. (The ids ascend alphabetically, so a browser check is two or three links.)');
});

// THE PAY AND TAX ROWS ARE HELD BY NAME, BECAUSE NOTHING ELSE HOLDS THEM (test audit, 22 Dec 2026). A row on the
// Railcard, FIP or Rangers guide cannot leave the register while a block cites it. The Pay Calculator's rows are
// cited by no block — they vouch for figures in code — so `pay-rates` deleted whole passed every suite: the
// register's "at least 15 rows" has 137 to spend. Retiring one is a decision; make it here as well.
test('the pay and tax rows, which no block anchors, are present by name', () => {
    const required = ['pay-rates', 'pay-income-tax', 'pay-ni', 'pay-student-loan', 'pay-scottish'];
    const pay = rows.filter(r => r.Guide === 'paycalc').map(r => r.ID);
    assert.deepEqual(required.filter(id => !pay.includes(id)), [], 'a pay or tax row has left the register, and its source with it');
    assert.deepEqual(pay.filter(id => !required.includes(id)), [], 'a paycalc row this list does not hold — add it, so it cannot leave unseen');
});

test('the railcard time-rule cards flagged in the audit are present and classified National', () => {
    // These are the exact rows whose wrong/over-absolute wording drove the v17.45 guide score down;
    // keep them in the register so a future edit can't drop their provenance.
    const required = ['rc-forces', 'rc-ff-peak', 'rc-senior-peak', 'rc-groupsave', 'rc-twotogether', 'rc-gold'];
    const byId = new Map(rows.map(r => [r.ID, r]));
    for (const id of required) {
        const row = byId.get(id);
        assert.ok(row, `required register entry "${id}" is missing`);
        assert.equal(row.Class, 'National', `entry "${id}" should be classified National`);
    }
});

// Block ↔ source linkage (v17.59, Tier 3)
// The structural checks above prove the register is COHERENT; they can't prove it is
// CONNECTED to the guides it vouches for. That gap is exactly how the Germany/Hungary/Italy
// FIP errors shipped — a wrong claim sat in the HTML with a "correct" register row nobody
// cross-referenced. Each high-risk guide block now carries a `data-guide-source="<id>"`
// attribute naming its register row; these tests enforce the two-way contract:
//   • every attribute in the HTML points at a real register row (no orphan refs), and
//   • every anchored guide's register row is referenced by at least one block (no dead rows).

// Every guide page, by its register Guide value (railcard-guide.html is "railcard"). FROM THE ONE PAGE
// LIST, scripts/app-pages.mjs: this was a hand-kept three, so a dangling data-guide-source on the Staff
// or Pay Calculator guide was never read at all — and nor would one on a guide added later have been.
/** @type {Map<string, string>} file → Guide value */
const GUIDE_OF_FILE = new Map(GUIDE_PAGES.map(p => [p.file, p.file.replace(/-guide\.html$/, '')]));

// The guides whose register rows must each be ANCHORED by a block, Guide value → file. Rows in other
// guides (paycalc) are exempt from that requirement: they render on a different surface. Every guide's
// blocks are still read, so a block on any guide citing a missing row, or another guide's, fails.
const ANCHORED = ['railcard', 'fip', 'rangers'];
/** @type {Record<string, string>} */
const GUIDE_FILES = Object.fromEntries(
    [...GUIDE_OF_FILE].filter(([, g]) => ANCHORED.includes(g)).map(([f, g]) => [g, f]));

test('the block linkage reads every guide page, and each anchored guide is one of them', () => {
    assert.ok(GUIDE_OF_FILE.size >= 5, `read only ${GUIDE_OF_FILE.size} guide pages from scripts/app-pages.mjs`);
    for (const [file, guide] of GUIDE_OF_FILE) assert.notEqual(guide, file, `${file} is not named <guide>-guide.html`);
    assert.deepEqual(ANCHORED.filter(g => !GUIDE_FILES[g]), [], 'an anchored guide has no page in scripts/app-pages.mjs');
});

/**
 * Pull every `data-guide-source="a b c"` value out of an HTML file, space-splitting so one
 * block can cite multiple rows (e.g. the FIP coupon step cites allocation + expiry).
 * @param {string} file
 * @returns {string[]} referenced register IDs, in document order (dupes preserved)
 */
function refsInFile(file) {
    // Comments are not rendered: a row whose only block was commented out, or whose id is merely mentioned in
    // one, is anchored by nothing a reader sees — and it counted (test audit, 22 Dec 2026).
    const html = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const ids = [];
    for (const m of html.matchAll(/data-guide-source="([^"]+)"/g)) {
        for (const id of m[1].trim().split(/\s+/)) if (id) ids.push(id);
    }
    return ids;
}

const registerIds = new Set(rows.map(r => r.ID));
const refsByFile = new Map([...GUIDE_OF_FILE.keys()].map(f => [f, refsInFile(f)]));

test('every data-guide-source in the guides points at a real register row (no orphan refs)', () => {
    for (const [file, ids] of refsByFile) {
        for (const id of ids) {
            assert.ok(registerIds.has(id),
                `${file}: data-guide-source="${id}" has no matching row in the GUIDE_SOURCES register`);
        }
    }
});

test('a block cites a row from its OWN guide (railcard blocks cite railcard rows, fip cite fip)', () => {
    const guideOf = new Map(rows.map(r => [r.ID, r.Guide]));
    for (const [file, guide] of GUIDE_OF_FILE) {
        for (const id of refsByFile.get(file) || []) {
            assert.equal(guideOf.get(id), guide,
                `${file}: cites "${id}", whose register Guide is "${guideOf.get(id)}" not "${guide}"`);
        }
    }
});

test('every anchored guide\'s register row is referenced by at least one guide block (no dead rows)', () => {
    for (const [guide, file] of Object.entries(GUIDE_FILES)) {
        const referenced = new Set(refsByFile.get(file));
        for (const row of rows.filter(r => r.Guide === guide)) {
            assert.ok(referenced.has(row.ID),
                `register row "${row.ID}" (${guide}) is not anchored by any data-guide-source in ${file} — ` +
                `add data-guide-source="${row.ID}" to the block it certifies, or remove the dead row`);
        }
    }
});

// The rendered "Checked" date must match the register (v19.05)
// The two-way ref contract above proves each claim is ANCHORED to a row. It does not check the one
// thing staff actually read: the date. Nine FIP country cards render "✓ Checked Jul 2026 — carrier
// rules change; reconfirm with RDG before you travel", hand-copied from the row's `Reviewed` column
// with nothing tying the two together.
//
// That is the highest-stakes drift in the guide system, and it fails in both directions. Re-review a
// country and bump only the register → the page understates its freshness. Edit the page text without
// the register → the page OVER-claims, and a staff member trusts travel information on the strength
// of a date that no review stands behind. Everywhere else in this codebase a hand-copied cross-file
// value gets a parity guard; this one is user-facing accuracy, so it earns one more than most.
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// WHAT A READER SEES, NOT WHAT THE FILE HOLDS (test audit, 22 Dec 2026). A test that asks whether a page SAYS
// something read the file whole, comments and all, and a comment is where an old rule goes when it is replaced:
// the Railcard panel's "arrive after 10:00" changed to 09:30 with the old line left in a comment passed, as did
// the checking sequence opening on the Railcard, the Rangers "out of scope, not invalid" rule, its 3-Day warning,
// the Saver's 18-year-old line and the FIP finder note — six for six. The pages are read with their comments gone.
/** A page as it renders: its comments removed. @param {string} file */
const rendered = (file) => readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
const renderedFip = () => rendered('fip-guide.html');

// EACH CARD IS BOUNDED BY ITS OWN ELEMENT (whole-app review, 10 Nov 2026, and again since). This read
// `data-guide-source="…" … </details>` lazily, which is right for a <details> card and wrong for the
// two not-FIP <div> cards: Sweden's match ran on to the next </details> and swallowed Finland and the
// North Sea ferry, so neither of their dates was ever compared (a stale Finland date passed,
// measured). A date now belongs to the nearest cited block that is still OPEN where the date sits.
//
// EVERY ROW, AND EVERY GUIDE (whole-app check, Nov 2026). It compared the FIRST row a card cites, and
// the FIP guide alone — so the Railcard guide's Family & Friends and HM Forces cards said "Checked · Aug
// 2026" over a row last reviewed in July, and nothing could see it. A block citing several rows is no
// fresher than the least recently reviewed of them: its date is the OLDEST, since a newer one claims a
// review for a row nobody re-read. A claim nested in a block keeps its own date, as it keeps its own
// state (guide-pages.md → "Evidence is per CLAIM"), so only the block's own rows count.
/**
 * Is the block that `b` (a match of its opening tag, the tag name in group 1) opens still open at `at`?
 * Counted by its own tag name, so a nested block of another kind does not close it.
 * @param {string} html @param {RegExpMatchArray} b @param {number} at
 */
function openAt(html, b, at) {
    const tags = new RegExp(`<(/?)${b[1]}\\b[^>]*>`, 'g');
    tags.lastIndex = (b.index ?? 0) + b[0].length;
    let depth = 1;
    for (let t = tags.exec(html); t && t.index < at; t = tags.exec(html)) {
        depth += t[1] ? -1 : 1;
        if (depth === 0) return false;
    }
    return true;
}

/**
 * Every "checked <Mon> <Year>" a guide renders, with the register ids of the block it belongs to.
 * @param {string} file
 * @returns {{ line: number, month: string, year: string, ids: string[] }[]}
 */
function renderedCheckedDates(file) {
    const html = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8')
        .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));   // comments are not rendered
    const blocks = [...html.matchAll(/<([a-z]+)\b[^>]*\bdata-guide-source="([^"]+)"[^>]*>/g)];
    return [...html.matchAll(/\b[Cc]hecked(?:&nbsp;|\s)+(?:·(?:&nbsp;|\s)+)?([A-Z][a-z]{2})(?:&nbsp;|\s)+(\d{4})\b/g)].map((m) => {
        const at = m.index ?? 0;
        const block = blocks.filter(b => (b.index ?? 0) < at && openAt(html, b, at)).at(-1);
        return { line: html.slice(0, at).split('\n').length, month: m[1], year: m[2], ids: block ? block[2].trim().split(/\s+/) : [] };
    });
}

test('every rendered "checked" date is the oldest Reviewed date of the rows its block cites', () => {
    const reviewedOf = new Map(rows.map(r => [r.ID, r.Reviewed]));
    const MIN = { 'fip-guide.html': 30, 'railcard-guide.html': 10, 'rangers-guide.html': 10 };
    for (const [file, min] of Object.entries(MIN)) {
        const dates = renderedCheckedDates(file);
        assert.ok(dates.length >= min, `${file}: found ${dates.length} rendered "checked" dates, expected at least ${min} — the scan is wrong`);
        // EVERY DATE THE PAGE SHOWS IS ONE THIS READ (test audit, 22 Dec 2026). The floor above has room in it,
        // and the scan reads one spelling: "Checked · December 2026" over a row reviewed in August — an
        // over-claim, the worse direction — passed on all three pages, because a date it cannot read is a date
        // it does not compare. So every mention of "checked" with a year after it must be one the scan read,
        // and every mark whose job is to give a date (a card's pill, a country card's line) must hold one.
        const html = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
        const mentions = [...html.matchAll(/[Cc]hecked[^<]{0,40}?\d{4}/g)].map(m => m[0]);
        assert.equal(mentions.length, dates.length,
            `${file}: ${mentions.length} places say "checked … <year>" and the scan read ${dates.length} of them — a date written ` +
            `another way ("Checked · <Mon> <Year>" is the form) is compared with nothing:\n  ${mentions.join('\n  ')}`);
        const key = html.match(/<div class="key"[^>]*>[\s\S]*?<\/div>/)?.[0] ?? '';
        const marks = [...html.replace(key, ' ').matchAll(/<(?:span|p) class="[^"]*\b(?:pill-checked|country-reviewed)\b[^"]*">([^<]*)</g)].map(m => m[1]);
        assert.ok(marks.length >= 10, `${file}: found ${marks.length} date marks (.pill-checked, .country-reviewed) — the scan is wrong`);
        const undated = marks.filter(t => !/[Cc]hecked(?:&nbsp;|\s)+(?:·(?:&nbsp;|\s)+)?[A-Z][a-z]{2}(?:&nbsp;|\s)+\d{4}\b/.test(t));
        assert.deepEqual(undated, [], `${file}: a mark that says "checked" gives no date the scan can read`);
        for (const d of dates) {
            assert.ok(d.ids.length, `${file}:${d.line}: "checked ${d.month} ${d.year}" sits in no block that cites a register row`);
            const mi = MONTHS.indexOf(d.month);
            assert.ok(mi >= 0, `${file}:${d.line}: "${d.month}" is not a recognised month abbreviation`);
            const shown = `${d.year}-${String(mi + 1).padStart(2, '0')}`;
            const backing = d.ids.map(id => `${reviewedOf.get(id) ?? '?'} ${id}`).sort();
            assert.equal(shown, backing[0].split(' ')[0],
                `${file}:${d.line}: shows "checked ${d.month} ${d.year}" (${shown}) over rows reviewed ${backing.join(', ')} — ` +
                'a freshness date staff rely on is the OLDEST review behind it: newer, it claims a review nobody did; ' +
                'older, it undersells the block');
        }
    }
    // And every FIP country and ferry card still shows one — the reason this check began there.
    const fipCards = renderedCheckedDates('fip-guide.html').filter(d => d.ids.some(id => /^fip-/.test(id)));
    assert.ok(fipCards.length >= 30, `expected every FIP country and ferry card to show a date, found ${fipCards.length}`);
});

// EVERY COUNTRY AND FERRY CARD SHOWS ITS EVIDENCE STATE (v20.31)
// The test above proves a date that IS shown is honest. It says nothing about a card that shows
// none — and that is the gap the page fell into. Between v20.25 and v20.30 the country audit ran a
// card at a time, each pass adding a "✓ Checked …" line to the cards it had just verified. By the
// end all 33 country and ferry cards had been read against their live Rail Staff Travel page and
// eleven of them still carried no line, purely because of which pass had touched them.
//
// That is worse than it sounds. The page's own country-finder note tells the reader, correctly,
// that "a card with no date has not yet been re-verified — treat it as a starting point, not a
// ruling". So eleven fully-sourced cards were actively telling staff to trust them less. An
// evidence marker that is present or absent by accident does not merely fail to inform; it
// misinforms, and it does so in the direction of the reader dismissing good information.
//
// The failure mode is silent both ways, which is why it needs a test rather than a convention:
// nothing renders wrong, nothing throws, and the missing line looks exactly like a deliberate
// "not checked". So the invariant is now structural — a country or ferry card carries an evidence
// line, or this fails. Adding a new card means deciding its evidence state, which is the decision
// that was being skipped.
test('every FIP country and ferry card states its evidence state', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    // EVERY CARD, WHICHEVER ELEMENT DRAWS IT (test audit, 22 Dec 2026). This read `<details>` cards alone, and the
    // countries with no FIP operator are `<div>` cards: Finland's "✓ Checked" line deleted outright passed every
    // suite. Each card is its own element to its own closing tag, and the cards read are held to the page's
    // own list of them — the country jump list — so a card drawn a third way cannot go unread either.
    const cards = [...html.matchAll(/<(details|div) id="((?:country-|ferry-)[^"]+)"[^>]*>/g)].map((open) => {
        const tags = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'g');
        tags.lastIndex = (open.index ?? 0) + open[0].length;
        let depth = 1, end = html.length;
        for (let t = tags.exec(html); t; t = tags.exec(html)) {
            depth += t[1] ? -1 : 1;
            if (depth === 0) { end = t.index; break; }
        }
        // [the opening tag, the id, the card's own content] — the shape the checks below read.
        return /** @type {[string, string, string]} */ ([open[0], open[2], html.slice((open.index ?? 0) + open[0].length, end)]);
    });
    assert.ok(cards.length >= 30,
        `expected the country/ferry cards to be found, got ${cards.length} — has the markup changed?`);
    const chips = [...(html.match(/<div class="country-jump">([\s\S]*?)<\/div>/)?.[1] ?? '').matchAll(/<a href="#(country-[a-z]+)"/g)].map(m => m[1]);
    assert.ok(chips.length >= 30, `premise: the country jump list was read (${chips.length} chips)`);
    assert.deepEqual(chips.filter(id => !cards.some(c => c[1] === id)), [], 'a country in the jump list whose card this test does not read');
    assert.ok(cards.some(c => c[0].startsWith('<div')), 'premise: the no-FIP-operator cards (<div>) are among the cards read');
    const bare = cards.filter(m => !/class="country-reviewed"/.test(m[2])).map(m => m[1]);
    assert.deepEqual(bare, [],
        `these FIP cards render no evidence line: ${bare.join(', ')}. The country-finder note tells ` +
        `readers an undated card is unverified, so a sourced card without one understates itself. ` +
        `Add the "✓ Checked <Mon> <Year> against Rail Staff Travel" line — or, if it genuinely is ` +
        `unverified, say so in the card rather than leaving the reader to infer it from silence`);
    // And every card must also cite the register row that backs it — an evidence line with no
    // anchor is a claim about a review nothing records.
    const unanchored = cards.filter(m => !/data-guide-source=/.test(m[0])).map(m => m[1]);
    assert.deepEqual(unanchored, [],
        `these FIP cards show an evidence line but cite no register row: ${unanchored.join(', ')}`);
});

test('the FIP country-finder note makes NO page-wide checked claim', () => {
    // THE BLANKET DATE IS RETIRED (v20.25)
    // The note used to say "These country cards were last reviewed Jul 2026". That is a single
    // claim standing in for 32 separate ones, and it can only ever be wrong in one of two
    // directions: stale, or — the moment ONE card is re-verified — an over-claim covering 31 cards
    // nobody looked at. The v20.25 country pass made that concrete: eight cards were checked
    // against live Rail Staff Travel pages and the rest were not, and no single date describes
    // that honestly.
    //
    // So the page now says each card carries its own date and that an undated card is not yet
    // verified, and this test guards the absence rather than the value. Per-card parity between
    // the visible date and the register is enforced by its own test above — that is where a date
    // claim belongs, because there it is bounded by the card making it.
    const html = renderedFip();
    assert.doesNotMatch(html, /country cards were last reviewed/,
        'the page-wide "last reviewed" claim is back — one date cannot speak for every card');
    const note = html.match(/<p class="cf-note">([\s\S]*?)<\/p>/);
    assert.ok(note, 'the country-finder note is missing');
    assert.match(note[1], /own checked date/,
        'the note must tell the reader where the real dates are');
    assert.match(note[1], /not yet been re-verified|has not yet/,
        'the note must say what an UNDATED card means — silence reads as "fine" otherwise');
});

// THE QUALIFYING PERIOD IS PUBLISHED, AND THE GUIDE MUST STATE IT (v20.34)
// The guide carried "you generally qualify after 12 months' service" for its whole life. v20.32
// removed it and asserted — in the guide AND, more damagingly, in the register — that NO qualifying
// period was published in any Rail Staff Travel source. An external review caught it: RST's FAQ page
// answers it directly, under "When am I eligible for FIP cards and International Coupons?".
//
// **The mistake was not the claim, it was the confidence.** Three RST pages had been read in full,
// the term grepped across them, and an absence concluded from their silence — without ever fetching
// `/rst/faqs.html`. A citation framework proves a claim HAS a source; it can never prove the search
// space was complete. That is a permanent property of this register, so the one conclusion it cannot
// safely reach on its own is "nobody publishes this".
//
// Hence a test rather than a comment: this is the first fact in the guide a new starter reads, both
// directions are actively harmful (turning away someone who qualifies; promising someone who does
// not), and it has now been wrong TWICE in opposite directions. It guards the CONCEPT — a year of
// continuous service — and the source, not a form of words.
test('FIP eligibility states the published one-year qualifying period, cited to the RST FAQ', () => {
    const html = renderedFip();
    const rows = readFileSync(new URL('./docs/GUIDE_SOURCES.md', REPO_ROOT_URL), 'utf8')
        .split('\n').filter(l => l.startsWith('| fip-eligibility '));
    assert.equal(rows.length, 1, 'exactly one fip-eligibility row');

    // The register must cite the page that actually answers it. The FAQ is where RST publish the
    // period; the Europe-and-FIP landing page (cited until v20.34) does not mention it, which is
    // precisely how the absence was mis-concluded.
    assert.match(rows[0], /raildeliverygroup\.com\/rst\/faqs\.html/,
        'fip-eligibility must cite the RST FAQ — the page that states the qualifying period');
    assert.match(rows[0], /continuous service/i, 'the register row must record the RULE, not just the source');

    // The rendered block a member reads. Match the CONCEPT (a year, continuous service) rather than
    // a sentence, so the copy stays free to change.
    const block = html.match(/data-guide-source="fip-eligibility"[\s\S]*?<\/div>/);
    assert.ok(block, 'the eligibility block is missing or no longer cites fip-eligibility');
    assert.match(block[0], /one year|1 year|1-year|12 months/i,
        'the guide must state the qualifying period — it is the first eligibility fact a new starter reads');
    assert.match(block[0], /continuous service/i,
        '"continuous" is the load-bearing word: broken service does not accrue');

    // And the specific false claim must never return, in the guide or the register.
    for (const [what, text] of [['fip-guide.html', html], ['docs/GUIDE_SOURCES.md', rows[0]]]) {
        assert.doesNotMatch(text, /no published qualifying period/i,
            `${what}: the v20.32 claim that no qualifying period is published is FALSE — RST's FAQ states one`);
    }
});

// ONE FACT, ONE ANSWER, WHEREVER THE PAGE SAYS IT (whole-app review, 10 Nov 2026)
// The FIP guide stated two facts twice and disagreed with itself both times: the undated-box penalty
// was "the box", "two boxes" and "the next box" in three places, and the adjoining-carrier box named
// the Irish Sea as a crossing a coupon is used on while the Irish Sea card says its allocation is
// nil. The register ties each block to its source; nothing tied a summary line to the detailed one.
test('fip: a fact the page states twice is stated the same way both times', () => {
    const html = renderedFip();
    const text = (/** @type {string} */ s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

    const undated = html.match(/data-guide-source="fip-coupon-undated"[\s\S]*?<\/div>/);
    assert.ok(undated, 'the undated-box block is missing or no longer cites fip-coupon-undated');
    const heading = text((undated[0].match(/<strong>([\s\S]*?)<\/strong>/) || ['', ''])[1]);
    assert.match(heading, /two boxes/i, `the undated-box heading must give the penalty its body gives: "${heading}"`);
    assert.match(text(undated[0]), /two boxes plus the fare/i, 'the undated-box body lost the penalty count');
    const mistake = html.match(/<li class="no">Boarding before dating a box[\s\S]*?<\/li>/);
    assert.ok(mistake, 'the Common mistakes line about dating a box is missing');
    assert.match(text(mistake[0]), /two boxes/i, 'Common mistakes must give the penalty the red box gives');

    const irish = html.match(/<details id="ferry-stena-irish-sea"[\s\S]*?<\/details>/);
    assert.ok(irish && /allocation is nil/i.test(text(irish[0])),
        'the Irish Sea card no longer says its allocation is nil — re-check this test against the register');
    const adjoining = html.match(/data-guide-source="fip-adjoining-carrier"[\s\S]*?<\/div>/);
    assert.ok(adjoining, 'the adjoining-carrier block is missing or no longer cites fip-adjoining-carrier');
    assert.match(text(adjoining[0]), /Irish Sea routes have none|Irish Sea[^.]*no coupons/i,
        'the adjoining-carrier box must say the Irish Sea has no coupons, or it reads as though one is used there');
});

// The same failure across two cards (whole-app review, 10 Nov 2026): Lithuania said FIP is not valid on
// the international services on the Vilnius–Tallinn line, while Latvia said FIP IS valid on LTG Link's
// Vilnius–Riga–Valga train — that line's first leg. Rail Staff Travel's Lithuania page both lists
// Vilnius–Riga as a reservation route and excludes the Tallinn line, so the source does not settle it:
// neither card may, and both must send the reader to Rail Staff Travel.
test('fip: the Lithuania and Latvia cards give one answer on the Vilnius–Riga train', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    for (const id of ['country-lt', 'country-lv']) {
        const card = html.match(new RegExp(`<details id="${id}"[\\s\\S]*?</details>`));
        assert.ok(card, `#${id} is missing`);
        const sentences = card[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
        const riga = sentences.filter(s => /Riga|Valga/.test(s));
        assert.ok(riga.length, `#${id} no longer speaks about the train to Riga — re-check this test`);
        assert.ok(riga.some(s => /ask Rail Staff Travel/i.test(s)), `#${id} must send the reader to Rail Staff Travel on Vilnius–Riga`);
        for (const s of riga) assert.doesNotMatch(s, /\bFIP (?:is )?valid\b/i, `#${id} settles the Vilnius–Riga question: "${s}"`);
    }
});

// A TAG'S WORDS DECIDE ITS COLOUR (whole-app check, Nov 2026). "Coupons: staff only" is amber — a limit:
// no coupons for family — on sixteen cards, and was green on Lake Constance's, where it read as good news.
test('fip: a tag that says the same thing wears the same colour on every card', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    /** @type {Map<string, Set<string>>} */
    const colours = new Map();
    for (const m of html.matchAll(/<span class="tag (tag-[a-z]+)">([^<]+)<\/span>/g)) {
        colours.set(m[2].trim(), (colours.get(m[2].trim()) ?? new Set()).add(m[1]));
    }
    assert.ok(colours.size > 20, `found ${colours.size} distinct tags — re-anchor this test`);
    const mixed = [...colours].filter(([, c]) => c.size > 1).map(([words, c]) => `"${words}": ${[...c].join(', ')}`);
    assert.deepEqual(mixed, [], 'the same tag in two colours: one of them tells the reader the wrong thing');
    assert.deepEqual([...(colours.get('Coupons: staff only') ?? [])], ['tag-warn'], 'coupons for the employee only is a limit, so amber');
});

// THE CZECH SUPPLEMENT IS NOT THE ONLY ONE (whole-app check, Nov 2026). Its box said "the one country where
// a leisure coupon costs you money", on a page whose Austria, Italy, Spain, Greece and Poland cards all
// charge coupon holders supplements. What is Czech, as fip-cz-supplement records, is that a LEISURE coupon
// pays it while a DUTY coupon does not.
test('fip: the Czech supplement box says what is Czech about it, and claims no "only country"', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const cz = (html.match(/<details id="country-cz"[\s\S]*?<\/details>/) || [''])[0];
    const box = cz.match(/<div class="box box-yellow[^"]*">\s*<strong>([\s\S]*?)<\/strong>/);
    assert.ok(box, 'the Czech card no longer opens an amber box (it works, with a supplement) with a heading — re-anchor this test');
    const heading = box[1].replace(/<[^>]+>/g, '');
    assert.match(heading, /leisure coupon/i, `the Czech box heading no longer says whose coupon pays: "${heading}"`);
    assert.match(heading, /duty coupon does not/i, `the Czech box heading no longer says the duty coupon does not pay: "${heading}"`);
    assert.doesNotMatch(html.replace(/<[^>]+>/g, ' '), /the (?:one|only) country where/i, 'an "only country" claim is back on the FIP guide');
});

// The ferries' introduction offered them "whether you're travelling as a foot passenger or taking a car",
// over the two routes it names (Ireland and Greece) whose sources give a vehicle no FIP discount at all
// (fip-stena-irish-sea, fip-attica; whole-app check, Nov 2026). It now says so, and is held to the cards.
test('fip: the ferries introduction promises nothing for a car that the cards do not give', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const words = (/** @type {string} */ s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const intro = words(html.match(/id="sec-ferries"[^>]*>[\s\S]*?<p class="section-intro">([\s\S]*?)<\/p>/)?.[1] ?? '');
    assert.match(intro, /Ireland or Greece/, `the ferries introduction no longer names the routes it is about: "${intro}"`);
    assert.doesNotMatch(intro, /taking a car|bring(?:ing)? a car|with (?:a|your) car/i, `the introduction offers FIP help for a car: "${intro}"`);
    for (const [id, rule] of [['ferry-stena-irish-sea', /does not cover carriage of a car/i], ['ferry-superfast', /no reduction for a vehicle/i]]) {
        const card = words(html.match(new RegExp(`<details id="${id}"[\\s\\S]*?</details>`))?.[0] ?? '');
        assert.match(card, rule, `${id} no longer says a vehicle gets no FIP discount — re-read the ferries introduction against it`);
    }
});

// guides-9 (whole-app review, 10 Nov 2026). The Heart of England and Thames cards said a 7-day ticket was
// "self-validated" and had its box dated. The Rover ticket pages give that rule to the FLEXI Rover —
// any few days within a longer period — and a ticket for consecutive days runs from the start date
// printed on it. Staff who learned the card's version would refuse a valid 7-day Rover for an empty box.
test('rangers: a box to date belongs to the Flexi Rover, never to a ticket for consecutive days', () => {
    const html = readFileSync(new URL('./rangers-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const rows = [...html.matchAll(/<div class="rr-row">[\s\S]*?<\/div>/g)].map(m => m[0]);
    assert.ok(rows.length > 20, `found ${rows.length} card rows — re-anchor this test`);
    const dating = rows.filter(r => /self-validat|dates? (?:a |the |each )?box/i.test(r));
    assert.ok(dating.length, 'no card row mentions dating a box — the Heart of England row states its Flexi version');
    for (const r of dating) {
        assert.match(r, /Flexi/, `a card row says a box is dated without naming the Flexi Rover:\n  ${r.replace(/\s+/g, ' ')}`);
    }
});

// Non-failing diagnostic: surface rows whose manual review is due, so the manual cadence in
// GUIDE_SOURCES.md has a nudge in CI logs. Deliberately NOT an assertion — the header says why.
// IT SPEAKS BEFORE THE MONTH, NOT AFTER IT (whole-app review, 10 Nov 2026). It used to list only
// rows whose Next month had already PASSED, so a row due this month printed nothing until the 1st
// of the next — and 28 rows due in November 2026 would all have turned "overdue" on 1 December with
// no earlier word. A reminder that arrives once the review is late is a record, not a reminder. So
// it now names the rows due this month and next, beside the overdue ones.

/**
 * Which rows the reminder names on a given day: Next already past (overdue), or Next this month or
 * the one after (due). Pure, so the window is testable on a fixed date.
 * @param {Array<Record<string,string>>} regRows @param {Date} now
 * @returns {{ overdue: Array<Record<string,string>>, due: Array<Record<string,string>> }}
 */
function reviewReminder(regRows, now) {
    const cur = now.getFullYear() * 12 + (now.getMonth() + 1); // 1-indexed month
    const monthOf = (/** @type {Record<string,string>} */ r) => {
        const [y, m] = r.Next.split('-').map(Number);
        return y * 12 + m;
    };
    return {
        overdue: regRows.filter(r => monthOf(r) < cur),
        due:     regRows.filter(r => monthOf(r) >= cur && monthOf(r) <= cur + 1),
    };
}

test('the review reminder names a row in the month before it falls due, and in its own month', () => {
    const fixture = [
        { ID: 'due-this-month', Next: '2026-11' },
        { ID: 'due-next-month', Next: '2026-12' },
        { ID: 'due-later', Next: '2027-01' },
        { ID: 'overdue', Next: '2026-10' },
    ];
    const { overdue, due } = reviewReminder(fixture, new Date(2026, 10, 10));   // 10 November 2026
    assert.deepEqual(due.map(r => r.ID), ['due-this-month', 'due-next-month']);
    assert.deepEqual(overdue.map(r => r.ID), ['overdue']);
    // Across a year end: in December, January is next month.
    assert.deepEqual(reviewReminder([{ ID: 'jan', Next: '2027-01' }], new Date(2026, 11, 31)).due.map(r => r.ID), ['jan']);
});

// THE REVIEW-CADENCE REMINDER is a notice, not a test: it logs due and overdue high-risk rows and can never
// fail, so it is not counted among the tests (it was one, ending `assert.ok(true)`). The rule it reads is
// tested above against a fixed date; this only says what is due today.
{
    const { overdue, due } = reviewReminder(rows, new Date());
    if (overdue.length) {
        console.warn(`\n⏰ GUIDE_SOURCES review overdue for ${overdue.length} row(s) — re-check against source and re-stamp:`);
        for (const r of overdue) console.warn(`   • ${r.ID} (${r.Guide}) — Next was ${r.Next}`);
    }
    if (due.length) {
        console.warn(`\n📅 GUIDE_SOURCES review due this month or next for ${due.length} row(s):`);
        for (const r of due) console.warn(`   • ${r.ID} (${r.Guide}) — Next ${r.Next}`);
    }
}

// A DRAFT ROW MUST BE VISIBLE ON THE PAGE IT CERTIFIES (v20.05)
// The register knowing a claim is unverified is worth nothing if the staff member reading the guide
// cannot tell. This is the `link-designer-deletion.js` lesson in a different file: the bin promised a 30-day
// countdown for ten versions after the purge was switched off, and what that cost was not the
// countdown — it was the reason to believe the next thing the panel said.
//
// So: every block anchored to a provisional row must carry that CLASS's own per-card marker, and any
// guide holding provisional rows must carry a banner that names which states are present. The banner
// alone is not enough — it scrolls away, and a printed or screenshotted card outlives it.
// AND THE STATE IS NOW PER-PRODUCT, NOT PER-PAGE (v20.10)
// The Rangers & Rovers guide shipped entirely Draft behind one page-wide banner. Once the owner had
// checked the products at source, that banner was actively misleading in the OTHER direction: eight
// well-sourced products and two contradictory ones presented as equally uncertain, so a reader could
// no longer tell which was which — the same "reason to believe the next thing" cost the
// link-designer-deletion bin note incurred, running the other way. Hence a marker per class, and a banner
// that has to mention every state actually present on the page.

/**
 * The banner element's own text.
 *
 * Sliced to the chip bar that follows it rather than matched with a lazy `</div>` pair — the first
 * version did the latter and the banner has no two adjacent closing divs, so the match ran on into
 * the rest of the document and picked up the words it was meant to be checking for. It passed a
 * mutation that deleted "conflict" from the banner (measured), which is the exact failure a
 * guard-the-guard pass exists to find. Fails loud if the anchor moves.
 * @param {string} html @param {string} file
 */
function bannerOf(html, file) {
    const i = html.indexOf('class="source-banner"');
    if (i === -1) return '';
    const j = html.indexOf('<nav', i);
    assert.ok(j > i, `${file}: could not bound the source banner — it is no longer followed by the ` +
        'chip bar, so this extraction is reading the wrong region. Fix the slice, do not widen it.');
    return html.slice(i, j);
}

test('a provisional register row is declared on the page it certifies', () => {
    // SCOPED PER GUIDE, and that is a fix rather than a detail (v20.38). These sets used to be built
    // across the WHOLE register, so the loop below asked every provisional guide to account for
    // every other guide's states. It passed only because exactly one page had provisional rows; the
    // moment the Railcard guide gained its first Draft row it was required to describe the Rangers
    // guide's Conflicts in its own banner. A cross-guide assertion is always wrong here — a banner
    // can only honestly summarise the page it sits on.
    const allProvisional = new Set(
        rows.filter(r => Object.keys(PROVISIONAL).includes(r.Class)).map(r => r.ID));
    if (allProvisional.size === 0) return;   // nothing to police — every row is settled

    const guides = new Set(rows.filter(r => allProvisional.has(r.ID)).map(r => r.Guide));
    for (const guide of guides) {
        const file = GUIDE_FILES[guide];
        if (!file) continue;           // paycalc renders elsewhere — same exemption as the linkage checks
        const html = rendered(file);

        /** @type {Record<string, Set<string>>} — THIS guide's provisional ids, by class. */
        const idsByClass = {};
        for (const cls of Object.keys(PROVISIONAL)) {
            idsByClass[cls] = new Set(
                rows.filter(r => r.Guide === guide && r.Class === cls).map(r => r.ID));
        }

        assert.match(html, /class="source-banner"/,
            `${file} certifies provisional claims but shows no source banner — a reader has no way ` +
            'to know. Add the banner, or settle the rows and reclassify them.');

        // The banner must name every provisional state actually on the page. One that says "draft"
        // over a page whose only unsettled rows are Conflicts sends the reader back to re-read a
        // source that has already been read — and one that omits a state entirely is worse than no
        // summary, because it reads as a complete one.
        // ITS WORDS, NOT ITS MARKUP (test audit, 22 Dec 2026). Every banner's title is `class="draft-title"`,
        // so "draft" was found in the class name on every page: the Railcard banner's one sentence about its
        // draft line was reworded away and this still passed.
        const banner = bannerOf(html.replace(/<!--[\s\S]*?-->/g, ' '), file).replace(/^[^>]*>/, ' ').replace(/<[^>]+>/g, ' ');
        let named = 0;
        for (const [cls, ids] of Object.entries(idsByClass)) {
            if (!ids.size) continue;
            named++;
            assert.match(banner, cls === 'Conflict' ? /conflict/i : /draft/i,
                `${file}: the banner does not mention ${cls}, but ${ids.size} ${cls} row(s) are on ` +
                `this page:\n  ${banner.replace(/\s+/g, ' ').slice(0, 200)}…`);
        }
        assert.ok(named > 0, `premise: ${file} was reached for a provisional row of its own`);

        // Every element carrying a provisional ref must carry THAT CLASS's marker. Matched on the
        // element's own attribute string, so an anchor that lost its marker is named individually
        // rather than the file passing on the strength of some OTHER card having one.
        for (const m of html.matchAll(/<[^>]*data-guide-source="([^"]+)"[^>]*>/g)) {
            const ids = m[1].trim().split(/\s+/);
            for (const [cls, markers] of Object.entries(PROVISIONAL)) {
                if (!ids.some(id => idsByClass[cls].has(id))) continue;
                assert.ok(markers.some(mk => m[0].includes(mk)),
                    `${file}: the block citing ${ids.join(' ')} is certified by a ${cls} row but ` +
                    `carries none of \`${markers.join('`, `')}\`:\n  ${m[0].slice(0, 140)}…`);
            }
        }
    }
});

// THE RULE THE LISTS EXIST FOR, HELD (test audit, 22 Dec 2026). "A Draft and a Conflict may never share a marker" was a
// comment: `rr-unresolved` added to the Draft list passed here and in the search index's own tests, and from then on a
// Draft row could sit behind the red "the source contradicts itself" callout with every check satisfied.
test('no provisional marker stands for two states', () => {
    const states = Object.entries(PROVISIONAL_MARKERS);
    assert.ok(states.length >= 3 && states.every(([, list]) => list.length > 0), 'premise: each provisional state has a marker');
    for (const [cls, list] of Object.entries(PROVISIONAL)) assert.ok(list.length > 0, `premise: ${cls} has a marker`);
    const shared = states.flatMap(([a, list], i) => states.slice(i + 1)
        .flatMap(([b, other]) => list.filter(mk => other.includes(mk)).map(mk => `${mk}: ${a} and ${b}`)));
    assert.deepEqual(shared, [], 'a marker that means two things tells the reader neither');
});

// A CONFLICT ROW MUST SAY WHAT THE CONFLICT IS (v20.10). The class is the cheap part; the value is
// the reader being able to see BOTH readings and decide what to do meanwhile. A row classified
// Conflict whose claim text does not describe the disagreement has recorded a mood, not evidence —
// and the next person to look at it has to redo the work that produced the classification.
test('every Conflict row describes the disagreement it found', () => {
    const conflicts = rows.filter(r => r.Class === 'Conflict');
    assert.ok(conflicts.length, 'no Conflict rows — if the class has fallen out of use, remove it');
    for (const r of conflicts) {
        assert.match(r.Section, /conflict/i,
            `${r.ID}: a Conflict row must name its state in the claim text, so the register reads ` +
            'correctly without cross-referencing the Class column');
        // Two sides, not one — the row has to hold both readings.
        assert.match(r.Section, /\bbut\b|\bwhile\b|\bwhereas\b/i,
            `${r.ID}: a Conflict row must state BOTH readings. If only one is recorded, the next ` +
            'reader cannot tell what was checked, and the classification is unactionable.');
    }
});

// MARYLEBONE-FIRST SEMANTICS (v20.37)
// The guide used to answer "does Chiltern participate somewhere?" and the answer was printed as the
// card's primary status. That is the wrong question at this gateline, and the page proved it: the
// West Midlands Day Ranger read "On us? ✓ Yes" while being unusable at Marylebone — its area stops
// at Leamington Spa. A staff member had to open the card and read four rows down to find that out.
//
// So every card now carries TWO machine-readable states, and the whole point is that ONE CANNOT BE
// INFERRED FROM THE OTHER. These tests exist to stop that inference creeping back: the failure is
// silent (a wrong badge renders perfectly), it is the exact defect this pass was commissioned to
// fix, and the consequence at a barrier is refusing a valid ticket or accepting an invalid one.
const RR_HTML = rendered('rangers-guide.html');   // comments gone: see `rendered`

/** Every element declaring the validity pair, as `{ id, myb, chiltern, attrs, block }`. */
function validityCards() {
    const out = [];
    for (const m of RR_HTML.matchAll(/<div\b([^>]*data-myb-validity="[^"]*"[^>]*)>/g)) {
        const attrs = m[1];
        const grab = (k) => (attrs.match(new RegExp(`${k}="([^"]*)"`)) || [])[1];
        // The card's own text runs to the next card or section heading — enough to assert what the
        // reader actually sees, without parsing HTML properly.
        const from = m.index + m[0].length;
        const nextCard = RR_HTML.indexOf('data-myb-validity', from);
        const nextSec = RR_HTML.indexOf('<h2 class="section"', from);
        const ends = [nextCard, nextSec].filter(i => i > -1);
        const end = ends.length ? Math.min(...ends) : RR_HTML.length;
        out.push({ id: grab('id'), myb: grab('data-myb-validity'), ch: grab('data-chiltern-validity'),
                   attrs, block: RR_HTML.slice(from, end) });
    }
    return out;
}

test('rangers: every product declares BOTH validity states, from a constrained set', () => {
    const cards = validityCards();
    assert.ok(cards.length >= 8, `expected the product cards to be found, got ${cards.length}`);
    // FOUR states, and `unconfirmed` is not a synonym for `conflict` — see the dedicated test below.
    const ALLOWED = new Set(['yes', 'no', 'conflict', 'unconfirmed']);
    for (const c of cards) {
        assert.ok(c.id, `a validity card has no id: ${c.attrs.slice(0, 90)}`);
        assert.ok(ALLOWED.has(c.myb), `${c.id}: data-myb-validity="${c.myb}" is not one of ${[...ALLOWED].join('/')}`);
        assert.ok(ALLOWED.has(c.ch), `${c.id}: data-chiltern-validity="${c.ch}" is not one of ${[...ALLOWED].join('/')}`);
    }
});

test('rangers: the Marylebone answer is never inherited from the Chiltern one', () => {
    // The defect this whole pass fixes, asserted as a property rather than a list of products:
    // there must be cards where Chiltern is yes and Marylebone is NOT. If that set ever empties,
    // either the guide has lost its point or somebody has "tidied" the two states into one.
    const cards = validityCards();
    const elsewhere = cards.filter(c => c.ch === 'yes' && c.myb === 'no');
    assert.ok(elsewhere.length >= 3,
        'no cards left where Chiltern participates but Marylebone is not valid — that combination ' +
        'is the reason this guide was restructured; losing it means the inference is back');
    // And each of them must SAY so where the reader is looking, not merely in a data attribute.
    for (const c of elsewhere) {
        assert.match(c.block, /not valid|Not valid/,
            `${c.id}: Chiltern-yes/Marylebone-no, but the card never says it is not valid here`);
    }
});

test('rangers: a Marylebone-valid card explains WHAT KIND of validity it is', () => {
    // "MYB ✓" alone is not enough — an All Line Rover and a one-return-journey product would wear
    // the same badge while meaning very different things at a barrier.
    // THE MARYLEBONE ANSWER'S OWN NOTE (test audit, 22 Dec 2026). This looked for a note anywhere on the card, and
    // the Chiltern answer beside it has one too: All Line's Marylebone note deleted passed. Read in its own cell.
    const valid = validityCards().filter(c => c.myb === 'yes');
    assert.ok(valid.length >= 3, `premise: found ${valid.length} Marylebone-valid cards`);
    for (const c of valid) {
        const cell = c.block.match(/<div class="rr-status">\s*<span class="rr-status-lbl">Marylebone<\/span>([\s\S]*?)<\/div>/)?.[1];
        assert.ok(cell, `${c.id}: no Marylebone cell was found in the card's status grid`);
        assert.match(cell, /myb-status--yes/, `${c.id}: no visible Marylebone-valid badge`);
        const note = rrText(cell.match(/<span class="rr-status-note">([\s\S]*?)<\/span>/)?.[1] ?? '').trim();
        assert.ok(note.length >= 10,
            `${c.id}: claims Marylebone validity with no one-line explanation of its scope (its note reads "${note}")`);
    }
});

test('rangers: status is carried by WORDS, not colour alone', () => {
    // A gateline copy may be printed in monochrome, and a screen reader gets no colour at all.
    // READ INSIDE THE BADGE ITSELF (guides audit, 16 Dec 2026). This searched the whole card for the word, and every card
    // says "Valid" somewhere else, so All Line's badge emptied to a bare "✓" passed. Each badge's own words, glyph first,
    // are now read from the badge, on both sides, and they must be the state the card declares.
    const WORDS = /** @type {Record<string, RegExp>} */ ({ yes: /✓ (?:Valid|Area only)$/, no: /⊘ Not valid$/,
        conflict: /⚠ Conflict$/, unconfirmed: /⚠ Check$/ });
    for (const c of validityCards()) {
        for (const [side, state] of /** @type {const} */ ([['myb', c.myb], ['ch', c.ch]])) {
            const badge = c.block.match(new RegExp(`<span class="${side}-status ${side}-status--([a-z]+)">([^<]*)</span>`));
            assert.ok(badge, `${c.id}: no ${side === 'myb' ? 'Marylebone' : 'Chiltern'} badge was found on the card`);
            assert.equal(badge[1], state, `${c.id}: the ${side}-status badge's class says "${badge[1]}", the card declares "${state}"`);
            const words = badge[2].replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
            assert.match(words, WORDS[state], `${c.id}: the ${side === 'myb' ? 'Marylebone' : 'Chiltern'} badge reads "${words}" — ` +
                `a "${state}" badge must say so in its own words, glyph first`);
        }
    }
});

test('rangers: the known operational conclusions are pinned', () => {
    // Researched against the products' own National Rail applicable-station lists (Aug 2026).
    // Concepts, not sentences: the ids and the two states, so wording stays free to change.
    const by = Object.fromEntries(validityCards().map(c => [c.id, c]));
    const EXPECT = {
        'rr-chiltern-ff': ['yes', 'yes'],   // London Marylebone is in its own station list
        'rr-allline':     ['yes', 'yes'],   // the before-10:00 bar names neither Chiltern nor MYB
        'rr-wmdr':        ['no',  'yes'],   // Chiltern stations stop at Leamington Spa
        'rr-wmfdr':       ['no',  'yes'],   // the Day Ranger's boundary — Leamington Spa in, Banbury out
        'rr-oxon':        ['no',  'yes'],   // Banbury, Kings Sutton, Bicester Village, Islip, Oxford
        'rr-heart':       ['no',  'yes'],   // Banbury + the Leamington–Birmingham corridor + Oxford
        'rr-thames':      ['no',  'conflict'],    // geography settled; operator disputed
        'rr-shakespeare': ['yes', 'yes'],   // v20.43: re-sourced at its real URL. "Valid from London
        //                                     Marylebone at any time" outward, and Chiltern Railways is one
        //                                     of its three named applicable operators. v20.37 had it as
        //                                     unconfirmed on a sitemap audit that found no entry — which was
        //                                     a fact about the catalogue, not about the page.
        // THE NEAR-MISSES, pinned too (guides audit, 16 Dec 2026): Cotswolds to "yes" passed every suite.
        'rr-cotswolds':     ['no', 'no'],   // GWR only (ce1), though Oxford is in its area
        'rr-severn-solent': ['no', 'no'],   // TfW, CrossCountry, GWR and South Western (s37)
    };
    for (const [id, [myb, ch]] of Object.entries(EXPECT)) {
        assert.ok(by[id], `card ${id} is missing`);
        assert.equal(by[id].myb, myb, `${id}: Marylebone validity changed — re-check the source before editing this`);
        assert.equal(by[id].ch, ch, `${id}: Chiltern validity changed — re-check the source before editing this`);
    }
});

// AN ABSENCE IS NOT A DISAGREEMENT — THE SAME RULE, ONE LEVEL DOWN (v20.37).
// The page has said since v20.10 that a Conflict is not a stronger Draft: re-reading fixes "nobody
// has looked" and can never fix "the publisher contradicts itself", so sending somebody back to a
// page that has already been read wastes time at a barrier. That rule was enforced on the CARD PILL
// and nowhere else — and when the Marylebone/Chiltern badges were added, the Shakespeare card
// promptly shipped `⚠ Conflict` over a product with no readable page at all, in the same release
// that wrote the rule down. The badge is the thing actually read now, so it is guarded too.
test('rangers: a product nobody can source is never badged as a self-contradicting one', () => {
    const cards = validityCards();
    const unconfirmed = cards.filter(c => c.myb === 'unconfirmed' || c.ch === 'unconfirmed');
    // NO PRODUCT CURRENTLY HOLDS `unconfirmed` (v20.43) — Shakespeare Explorer was the only one and
    // it has been re-sourced. This test used to REQUIRE an instance, and told a future reader to
    // delete the state along with the test once none was left. Keeping the state and dropping that
    // requirement is the better answer: an absence and a disagreement are genuinely different
    // answers, it took a shipped defect to learn that, and the next unsourceable product should
    // inherit the distinction rather than reinvent it.
    //
    // But a test that can only pass vacuously is worth nothing, so the load-bearing half now runs
    // ALWAYS: the two states must stay visually distinguishable in the CSS, whether or not a card
    // is using one today. The per-card half below simply has nothing to iterate over for now.
    for (const c of unconfirmed) {
        assert.doesNotMatch(c.block, /status--conflict/,
            `${c.id}: an unsourceable product wears a CONFLICT badge. Nobody has read a source for ` +
            'it, which is the opposite of two readings disagreeing, and the two must never share a marker');
        assert.match(c.block, /status--unconfirmed/, `${c.id}: no visible unconfirmed badge`);
    }
    // And the two states must be visually distinguishable, not merely differently named — the
    // whole failure mode is a reader treating one as the other at a glance.
    const css = readFileSync(new URL('./rangers-guide.css', REPO_ROOT_URL), 'utf8');
    // BOTH BADGES (test audit, 22 Dec 2026): the Marylebone one alone was read, and the only conflict badge a card
    // wears today is the Chiltern one — whose unconfirmed style made identical to its conflict style passed.
    for (const side of ['myb', 'ch']) {
        const decl = (/** @type {string} */ cls) => (css.match(new RegExp(`\\.${side}-status--${cls}\\s*\\{([^}]*)\\}`)) || [])[1];
        const [conflict, unconf] = [decl('conflict'), decl('unconfirmed')];
        assert.ok(conflict && unconf, `both ${side}-status badge states must be styled in rangers-guide.css`);
        assert.notEqual(conflict.replace(/\s+/g, ' ').trim(), unconf.replace(/\s+/g, ' ').trim(),
            `the ${side}-status conflict and unconfirmed badges are styled identically — they are different answers ` +
            'and a reader must be able to tell them apart without reading the word');
    }
});

// THE KEY EXPLAINS ONLY WHAT A CARD WEARS (whole-app check, Nov 2026). It taught the amber "⚠ Check" badge — a
// product nobody can read a source for — when no product had been unconfirmed since v20.43: a reader learnt a
// marker they would never meet, and looked for it. The state stays (the test above keeps its badge apart from the
// conflict one); its key line comes back with the next product that wears it.
test('rangers: the key explains only the markers a card on the page wears', () => {
    const html = RR_HTML.replace(/<!--[\s\S]*?-->/g, ' ');
    const key = html.match(/<div class="key"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(key, 'the Rangers key was not found');
    const cards = html.replace(key[0], ' ');
    const marks = [...key[1].matchAll(/<span class="key-item"><span class="([^"]+)">/g)].map(m => m[1].trim().split(/\s+/).at(-1) ?? '');
    assert.ok(marks.length >= 5, `only ${marks.length} key entries were read — the scan is wrong`);
    for (const cls of marks) {
        assert.match(cards, new RegExp(`class="[^"]*\\b${cls}\\b`), `the key explains .${cls}, which no card on the page wears`);
    }
});

// …AND EVERY MARKER A CARD WEARS IS IN THE KEY (review, 22 Nov 2026). The test above is one direction only: a
// product marked unconfirmed (amber "⚠ Check") could ship with its key line still absent and every check green —
// a gateline reader then meets a badge the page never explains. The Chiltern side is keyed by its tokens: a
// "yes" badge reads as ✓ and a "no" as ⊘; an unconfirmed badge needs a key line of its own.
test('rangers: every marker a card wears is explained in the key', () => {
    const html = RR_HTML.replace(/<!--[\s\S]*?-->/g, ' ');
    const key = html.match(/<div class="key"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(key, 'the Rangers key was not found');
    const keyed = new Set([...key[1].matchAll(/<span class="key-item"><span class="([^"]+)">/g)].flatMap(m => m[1].trim().split(/\s+/)));
    const cards = html.replace(key[0], ' ');
    const worn = new Set([...cards.matchAll(/class="(?:myb-status|ch-status|pill) ((?:myb-status|ch-status|pill)-[a-z-]+)"/g)].map(m => m[1]));
    assert.ok(worn.size >= 3, `only ${worn.size} worn markers were read — the scan is wrong`);
    // A conflict badge, on either side, is the "⚠ conflict" state the key's conflict line explains in the same words;
    // an UNCONFIRMED one ("⚠ Check", amber) is a different state and needs a line of its own.
    const CHILTERN_TOKEN = /** @type {Record<string, string>} */ ({ 'ch-status--yes': 'tok-ok', 'ch-status--no': 'tok-no',
        'ch-status--conflict': 'pill-conflict', 'myb-status--conflict': 'pill-conflict' });
    for (const mark of worn) {
        const explainedBy = CHILTERN_TOKEN[mark] ?? mark;
        assert.ok(keyed.has(explainedBy), `a card wears "${mark}" but the key has no line for it — add one to the key strip`);
    }
});

test('rangers: the Thames 7-Day conflict never leaks onto the 3-Day product', () => {
    // Two different tickets. The 3-Day page names GWR only; merging the finding would invent
    // validity for a product that does not have it.
    assert.match(RR_HTML, /3 Day version is a different ticket/i,
        'the 3-Day warning has gone — the duration is load-bearing in this card');
});

test('rangers: a break-of-journey conflict does not make the whole product look doubtful', () => {
    // The claim-level evidence model, asserted end to end: the Shakespeare card must NOT carry the
    // whole-card conflict marker, while its break-of-journey callout must.
    // The WHOLE opening tag (guides audit, 16 Dec 2026): this sliced from `id=` to the first `>`, and the card's class
    // comes BEFORE its id, so `rr-card--conflict` added to it passed.
    const open = RR_HTML.match(/<div\b[^>]*\bid="rr-shakespeare"[^>]*>/)?.[0] ?? '';
    assert.match(open, /\bclass="[^"]*\brr-card\b/, 'premise: the Shakespeare card\'s opening tag was read');
    const card = RR_HTML.slice(RR_HTML.indexOf(open));
    assert.ok(!open.includes('rr-card--conflict'),
        'the Shakespeare card carries a whole-card conflict marker again — one unresolved secondary ' +
        'condition must not make its basic validity read as doubtful');
    assert.match(card.slice(0, card.indexOf('<h2')), /rr-unresolved[^>]*data-guide-source="rr-shakespeare-boj"|data-guide-source="rr-shakespeare-boj"[^>]*rr-unresolved/,
        'the break-of-journey conflict must be carried by its own claim-level callout');
});

// RANGERS: WHAT THE GUIDES AUDIT FOUND UNGUARDED (16 Dec 2026)
// Each test below was written after a mutation of the page passed every suite: the stripe, the tokens, the gateline
// facts and the conflict callout's colour were all free to change. They are concepts, not sentences.

/** A card's visible words: comments, tags and the page's entities gone. @param {string} html */
const rrText = (html) => html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** The card (or near-miss) with this id, as `{ attrs, block, text }`. @param {string} id */
const rrCard = (id) => {
    const c = validityCards().find(v => v.id === id);
    assert.ok(c, `card ${id} is missing`);
    const block = c.block.replace(/<[^>]*$/, '');   // the block ends inside the NEXT card's opening tag
    return { ...c, block, text: rrText(block) };
};

// THE STRIPE IS THE MON–FRI TIME RULE (B2). The Shakespeare Explorer was green — "any time" — over a before-10:00
// Mon–Fri return bar. A card with a ⊘ time row is amber; a green card says it is clear in a ✓ row and has no ⊘.
test('rangers: a card\'s stripe follows its time rows — green has no Mon–Fri bar, a bar makes it amber', () => {
    const cards = validityCards().filter(c => /\bclass="[^"]*\brr-card\b/.test(c.attrs));
    assert.ok(cards.length >= 8, `found ${cards.length} product cards — the scan is wrong`);
    for (const c of cards) {
        const stripe = ['rr-green', 'rr-amber'].filter(k => new RegExp(`\\b${k}\\b`).test(c.attrs));
        assert.equal(stripe.length, 1, `${c.id}: a card wears exactly one stripe, green or amber — it wears ${stripe.join(' + ') || 'none'}`);
        const barred = /class="rr-cutoff no"/.test(c.block);
        if (stripe[0] === 'rr-green') {
            assert.ok(!barred, `${c.id}: a green ("any time") card carries a ⊘ time row — the stripe must be amber`);
            assert.match(c.block, /class="rr-cutoff ok"/, `${c.id}: a green card has no ✓ time row saying it is clear`);
        } else {
            assert.ok(barred, `${c.id}: an amber card with no ⊘ time row — what is its morning bar?`);
        }
    }
});

// A TOKEN MEANS WHAT THE KEY SAYS (B1). The Shakespeare return bar wore ⚠, the key's mark for a source that contradicts
// itself, on the card with a real conflict. Every token on the page is one the key defines, with its glyph.
test('rangers: every ✓/⊘ token on a card is one the key defines, glyph and class together', () => {
    const html = RR_HTML.replace(/<!--[\s\S]*?-->/g, ' ');
    const key = html.match(/<div class="key"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(key, 'the Rangers key was not found');
    const keyed = new Map([...key[1].matchAll(/<span class="tok (tok-[a-z]+)">([^<]+)<\/span>/g)].map(m => [m[1], m[2]]));
    assert.ok(keyed.size >= 2, `the key defines ${keyed.size} tokens — the scan is wrong`);
    const worn = [...html.replace(key[0], ' ').matchAll(/<span class="(tok[^"]*)">([^<]*)<\/span>/g)];
    assert.ok(worn.length >= 10, `only ${worn.length} tokens were read on the cards — the scan is wrong`);
    for (const [, cls, glyph] of worn) {
        const kind = cls.split(/\s+/).find(k => k.startsWith('tok-'));
        assert.ok(kind && keyed.has(kind), `a card wears a token "${glyph}" of class "${cls}", which the key does not define`);
        assert.equal(glyph, keyed.get(kind), `a .${kind} token reads "${glyph}"; the key gives it "${keyed.get(kind)}"`);
    }
    // And a time row's colour and token agree: a ⊘ row is a "no" row, a ✓ row an "ok" row.
    for (const m of html.matchAll(/<span class="rr-cutoff ?([a-z]*)"><span class="tok ?([a-z-]*)">/g)) {
        assert.equal(`tok-${m[1]}`, m[2], `a time row "rr-cutoff ${m[1]}" carries a "${m[2] || 'bare'}" token`);
    }
});

// THE GATELINE FACTS THEMSELVES (M5–M7). Only the validity pairs were pinned; each of these was reversed in a mutation
// and every suite stayed green.
test('rangers: the boundaries a gateline acts on are pinned — Banbury, Oxford Parkway, Bicester North', () => {
    /** Every mention of `name` in `text` has a "not" beside it. @param {string} text @param {string} name */
    const negated = (text, name) => [...text.matchAll(new RegExp(name, 'g'))]
        .every(m => /\bnot\b|\boutside\b/.test(text.slice(Math.max(0, (m.index ?? 0) - 45), (m.index ?? 0) + name.length + 45)));
    for (const id of ['rr-wmdr', 'rr-wmfdr']) {
        const { text } = rrCard(id);
        assert.match(text, /Banbury/, `${id}: the card no longer names Banbury, the station a London passenger reaches first`);
        assert.ok(negated(text, 'Banbury'), `${id}: Banbury is mentioned without being outside the West Midlands area: "${text}"`);
    }
    for (const [id, names] of /** @type {const} */ ([['rr-oxon', ['Oxford Parkway', 'Bicester North']],
        ['rr-heart', ['Oxford Parkway', 'Bicester North', 'Bicester Village']]])) {
        const { text } = rrCard(id);
        for (const n of names) {
            assert.match(text, new RegExp(n), `${id}: the near-miss ${n} is no longer named`);
            assert.ok(negated(text, n), `${id}: ${n} is mentioned without being outside the area`);
        }
    }
    // The Thames 7-Day's station list (its Area row) holds neither near-miss, and says Marylebone is not in it.
    const thames = rrCard('rr-thames').text;
    const area = thames.match(/Area (Thames Valley[^]*?)(?= When | $)/)?.[1] ?? thames.match(/Area ([^]*)$/)?.[1] ?? '';
    assert.match(area, /Banbury.*Oxford/, 'rr-thames: the Area row no longer lists its Chiltern stations');
    assert.doesNotMatch(area, /Oxford Parkway|Bicester North/, 'rr-thames: a near-miss station has entered its station list');
    assert.match(area, /Marylebone is not/, 'rr-thames: the Area row no longer says Marylebone is not in it');
});

test('rangers: the times and the gates a gateline acts on are pinned — All Line\'s 04:29, FF\'s gates, Shakespeare\'s bar', () => {
    const allLine = rrCard('rr-allline').text;
    assert.match(allLine, /04:29 the morning after the expiry date/, 'rr-allline: the 04:29 rule has gone or changed');
    const ff = rrCard('rr-chiltern-ff').text;
    assert.match(ff, /does not operate the automatic gates/, 'rr-chiltern-ff: the card no longer says the e-ticket will not open the gates');
    assert.doesNotMatch(ff, /opens? the (?:automatic )?gates/, 'rr-chiltern-ff: the card says the e-ticket opens the gates');
    const back = rrCard('rr-shakespeare').block.match(/<span class="rr-lbl">Back<\/span>[\s\S]*?<\/div>/)?.[0] ?? '';
    assert.match(back, /class="rr-cutoff no"/, 'rr-shakespeare: the return is no longer barred');
    assert.match(rrText(back), /arrive London before 10:00, Mon–Fri/, 'rr-shakespeare: the return bar is no longer "arrive London before 10:00, Mon–Fri"');
});

// A CALLOUT THAT SAYS "SOURCE CONFLICT" IS RED (M3). Dropping `rr-unresolved` from the Thames operator callout passed,
// because the card's own marker satisfied the register test; the callout then turned amber, which on this page means
// "here is the answer, act on it".
test('rangers: every callout labelled "source conflict" is drawn as unresolved', () => {
    const html = RR_HTML.replace(/<!--[\s\S]*?-->/g, ' ');
    const callouts = [...html.matchAll(/<div class="([^"]*\brr-chiltern\b[^"]*)"[^>]*>\s*<span class="ct-label">([^<]*)<\/span>/g)];
    const disputed = callouts.filter(m => /source conflict/i.test(m[2].replace(/&mdash;/g, '—')));
    assert.ok(disputed.length >= 2, `found ${disputed.length} "source conflict" callouts — Shakespeare and Thames each carry one`);
    for (const m of disputed) {
        assert.match(m[1], /\brr-unresolved\b/, `the callout "${m[2]}" says source conflict but is drawn as an ordinary (amber) note`);
    }
});

// NO PROVISIONAL MARKER ON A SETTLED BLOCK — the other direction of "a provisional register row is declared on the
// page it certifies" (M1, generalised). A Conflict or Draft marker on a block whose rows are all settled tells a reader
// to distrust facts that were read and agree.
test('a block whose register rows are all settled wears no provisional marker', () => {
    const classOf = new Map(rows.map(r => [r.ID, r.Class]));
    const markers = Object.values(PROVISIONAL).flat();
    for (const file of Object.values(GUIDE_FILES)) {
        const html = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
        for (const m of html.matchAll(/<[a-z]+\b[^>]*\bdata-guide-source="([^"]+)"[^>]*>/g)) {
            const ids = m[1].trim().split(/\s+/);
            if (ids.some(id => Object.keys(PROVISIONAL).includes(classOf.get(id) ?? ''))) continue;
            const cls = (m[0].match(/\bclass="([^"]*)"/)?.[1] ?? '').split(/\s+/);
            const worn = markers.filter(mk => cls.includes(mk));
            assert.deepEqual(worn, [], `${file}: the block citing ${ids.join(' ')} — every row settled — wears ${worn.join(', ')}`);
        }
    }
});

// THE ADVANCE-SALE LIMIT IS TWO ROVERS', NOT EVERY ROVER'S (B3). The note said "a Rover may not be issued more than 3
// days ahead … a Rover rule, not one product's", and the Shakespeare Explorer — "A Rover ticket" on sh1 — states no
// limit at all ("Pre-booking Requirement: None"). A clerk following the note refused a sale the product allows.
test('rangers: the 3-day advance-sale limit is stated for the Rovers whose pages say it, never for every Rover', () => {
    const note = RR_HTML.match(/<div\b[^>]*data-guide-source="rr-advance-sale"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    assert.ok(note, 'the advance-sale note was not found');
    const text = rrText(note);
    assert.match(text, /3 days ahead/, 'the advance-sale note no longer states the 3-day limit');
    for (const product of ['Heart of England', 'Freedom of Severn & Solent']) {
        assert.ok(text.includes(product), `the advance-sale note no longer names the ${product} Rover, whose page states the limit`);
    }
    assert.doesNotMatch(text, /\bA Rover (?:may|must|cannot)\b|Rover rule, not one product|every Rover|all Rovers/i,
        'the advance-sale note states the limit for every Rover again — sh1 (Shakespeare Explorer) sets none');
    assert.match(text, /Shakespeare Explorer[^.]*no limit/, 'the advance-sale note no longer says the Shakespeare Explorer sets no limit');
});

test('rangers: absence from the page is never presented as invalidity', () => {
    assert.match(RR_HTML, /do not assume it is invalid|out of scope, not invalid/i,
        'the non-exhaustive rule has gone — a ticket missing from this page is out of scope, not invalid');
    assert.doesNotMatch(RR_HTML, /only these tickets are valid/i);
});

// RAILCARD: THE MARYLEBONE OPERATIONAL CONTRACT (v20.38)
// Every test below pins a claim that, if it regressed, would make a colleague refuse a valid discounted ticket or accept
// an invalid one; two (the Network boundary, "16-17 is digital only") shipped and stood for months. They pin the meaning
// a reader takes away, never the prose, which must stay free to improve.
/** …and `.keep-range` gone, which only holds a range on one line: a test reads the range. */
const unheld = (/** @type {string} */ html) => html.replace(/<span class="keep-range">([^<]*)<\/span>/g, '$1');

// A blind replace once held a held range again, "1<span>6–17</span>" (27 Dec 2026): it looks right, but the drawer's search read
// "6" and "17", and every test here that reads a range past `unheld` read it broken.
test('a held range is held once, whole', () => {
    for (const file of GUIDE_OF_FILE.keys()) {
        const split = [...rendered(file).matchAll(/<span class="keep-range">[^<]*<span class="keep-range">[^<]*<\/span>|\d<span class="keep-range">\d/g)].map(m => m[0]);
        assert.deepEqual(split, [], `${file}: a range held inside another splits its figures`);
    }
});
const RC_HTML = unheld(rendered('railcard-guide.html'));   // comments gone: see `rendered`

/** Visible text of a fragment: no comments, no tags, every entity the page uses read as its character — a banned
 *  phrase with a `&nbsp;` in it is still the phrase. @param {string} s */
const rcText = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&amp;/g, '&').replace(/&middot;/g, '·')
    .replace(/&rsquo;/g, '’').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
/** The page's visible text. */
const RC_TEXT = rcText(RC_HTML);

/* THE CORRECTION CALLOUTS ARE THE ONE PLACE THE OLD WRONG WORDING MAY APPEAR: whoever learned it here must be told, in those
 * words, that it was wrong. So the "must not say X" scans below run without the `.rc-correction` blocks, and
 * `correctionsAreNegations` fails on a block with no explicit negation, so no live claim can hide in one. */
const CORRECTIONS = [...RC_HTML.matchAll(/<div class="rc-chiltern rc-correction">([\s\S]*?)<\/div>/g)]
    .map(m => m[1]);
const RC_TEXT_LIVE = rcText(RC_HTML.replace(/<div class="rc-chiltern rc-correction">[\s\S]*?<\/div>/g, ' '));

/* ONE CARD, BOUNDED BY ITSELF (audit, 16 Dec 2026): it ends where the next card or section heading starts. A fixed slice ran
 * into the NEXT card, so a broken Two Together window passed on GroupSave's "09:30". */
const RC_CARD_START = /<div class="rc(?: [^"]*)?" id="rc-[a-z0-9-]+"/g;
/** @param {string} id @returns {string} the card's markup, comments stripped */
function rcCard(id) {
    const at = RC_HTML.indexOf(`id="${id}"`);
    assert.ok(at > 0, `premise: the Railcard guide has a card #${id}`);
    const ends = [RC_HTML.indexOf('<h2', at)];
    RC_CARD_START.lastIndex = at + 1;
    const next = RC_CARD_START.exec(RC_HTML);
    if (next) ends.push(next.index);
    const end = Math.min(...ends.filter(e => e > at));
    return RC_HTML.slice(at, end).replace(/<!--[\s\S]*?-->/g, ' ');
}

test('railcard: a correction callout must actually negate what it quotes', () => {
    assert.ok(CORRECTIONS.length >= 2,
        `expected the shipped-error corrections to be present, found ${CORRECTIONS.length}`);
    for (const c of CORRECTIONS) {
        assert.match(c, /was wrong|that was wrong|used to say|removed|corrected/i,
            'a .rc-correction block does not negate the wording it quotes. This class is exempt from ' +
            'the "must not say" guards precisely because it contradicts the old claim — a block that ' +
            'only restates it would slip a live error past every check below:\n  ' + c.slice(0, 160));
    }
});

test('railcard: a box that tells of this guide\'s old wording leads with the rule, and its history follows', () => {
    // Review, 15 Nov 2026. Three boxes opened "Changed Aug 2026: this guide used to say the Saver was
    // digital only…", so a reader at the gateline met the old wrong rule before the right one, and the
    // instruction to act on came last. Each now opens on the rule; the history follows on a line of its
    // own, dated, because a member who learned the old rule here needs to be told when it changed and
    // in what words. This holds every box that tells of the guide's past wording, whatever its class:
    // the Jobcentre Plus note is an UNSOURCED box, not a correction, and had the same order.
    const boxes = [...RC_HTML.matchAll(/<div class="rc-chiltern[^"]*"[^>]*>([\s\S]*?)<\/div>/g)]
        .map(m => m[1]).filter(b => /this guide used to/i.test(b));
    assert.ok(boxes.length >= 3, `expected the three boxes that tell of this guide's old wording, found ${boxes.length}`);
    for (const b of boxes) {
        const [lead, ...rest] = b.split(/<br\s*\/?>/i);
        const said = lead.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const label = (lead.match(/<span class="ct-label">([\s\S]*?)<\/span>/) || [])[1] ?? '';
        assert.ok(label, `the box must open with its rule as a label:\n  ${said.slice(0, 120)}`);
        assert.doesNotMatch(label, /\b(?:19|20)\d{2}\b|\b(?:changed|removed|corrected|updated)\b/i,
            `the box opens on WHEN it changed, not on what to do — the rule leads:\n  ${said.slice(0, 120)}`);
        assert.doesNotMatch(lead, /used to|was wrong/i,
            `the old wording comes before the rule — put it after the rule, on its own line:\n  ${said.slice(0, 120)}`);
        assert.ok(rest.length, `the history needs a line of its own, after the rule:\n  ${said.slice(0, 120)}`);
        const history = rest.join(' ');
        assert.match(history, /this guide used to/i, `the history line is missing:\n  ${said.slice(0, 120)}`);
        assert.match(history, /<span class="ct-label">(?:Changed|Removed|Corrected) [A-Z][a-z]{2} \d{4}:<\/span>/,
            `the history must keep its date, so a member who learned the old rule can tell when it changed:\n  ${said.slice(0, 120)}`);
    }
});

test('railcard: the Network area ends at Banbury, and Birmingham is outside it', () => {
    // THIS TEST HAS NOW BEEN WRITTEN THREE TIMES, AND THE HISTORY IS THE USEFUL PART.
    //   1. It pinned "the area reaches Birmingham" — a v20.38 "correction" inferred from the
    //      railcard map's station INDEX, which lists Birmingham Moor Street and Snow Hill.
    //   2. The inference was invalid: the same index lists Bristol, Taunton and Exeter, so it
    //      indexes the rail-services map, not the boundary. The claim was withdrawn to Draft.
    //   3. It was then settled properly. The boundary is a 41-vertex filled polygon in the map PDF;
    //      point-in-polygon against a rendered copy puts Banbury INSIDE and on the edge (it is the
    //      boundary station), and Leamington Spa, Warwick, Solihull, Coventry and Birmingham
    //      OUTSIDE. Bristol tests outside too, which is the method checking itself.
    //
    // So the ORIGINAL guide was right and the "correction" was the error. What this test protects is
    // the answer, not either author: asserting Birmingham is inside would make a gateline accept
    // invalid tickets, which is the more expensive direction of the two.
    const body = rcCard('rc-network');

    assert.match(body, /reaches <strong>Banbury and\s+Kings Sutton<\/strong> and stops/i,
        'the Network card must state where the area ends on our line');
    assert.match(body, /Birmingham Moor Street \/ Snow Hill are outside/i,
        'the card must name Birmingham as OUTSIDE. Verified by point-in-polygon against the map\'s ' +
        'own boundary — do not "correct" this from the map\'s station index, which also lists Bristol.');
    assert.match(body, /Banbury is the boundary station/i,
        'naming Banbury as THE boundary station is what makes the buy-before-you-cross rule usable');
});

test('railcard: no card claims Birmingham is inside the Network area', () => {
    // The bad inference had already spread to Family & Friends, Senior and the Gold comparison
    // before it was caught. Asserted page-wide so it cannot return through any one of them.
    // (The Network card names Birmingham as OUTSIDE, which these patterns deliberately do not match.)
    assert.doesNotMatch(RC_TEXT_LIVE, /Birmingham is inside the (?:Network )?area/i);
    assert.doesNotMatch(RC_TEXT_LIVE, /wholly within it and the peak rule applies/i);
    assert.doesNotMatch(RC_TEXT_LIVE, /both the Gold Card area and the Network Railcard area include/i);
});

test('railcard: a physical 16-17 Saver is never described as not genuine', () => {
    // THE ERROR THIS PREVENTS: "Digital only — no physical card" on a product whose official
    // conditions describe a physical Saver in six separate clauses. This one is asserted hardest,
    // because acting on it means refusing a valid card belonging to a 16-year-old.
    const body = rcCard('rc-1617').replace(/<div class="rc-chiltern rc-correction">[\s\S]*?<\/div>/g, ' ');
    assert.doesNotMatch(body, /digital only/i,
        'the 16-17 Saver is described as digital only again — the official conditions describe a ' +
        'PHYSICAL Saver throughout (2.1, 2.2.1, 2.8.1, 3.1-3.3). Both formats are genuine.');
    assert.match(body, /physical or digital/i, 'the 16-17 Saver must state that both formats are genuine');
    // The real constraint, which the old text displaced: you cannot buy one at a station.
    assert.match(body, /not sold at stations|not available to purchase at stations/i);
});

test('railcard: an 18-year-old holding a Saver is legitimate, and the check is the expiry date', () => {
    // This asserted the literal string "17 August 2026" until v21.97, which was right while the
    // change was still ahead: a gateline needed the date to know the rule was about to move. It has
    // moved — the source now reads "can NOW buy" and names no date — so pinning the date would keep
    // a historical footnote on the page for ever, which is what its own source-register row asked
    // this test not to do.
    //
    // What is asserted instead is the thing a gateline acts on, which was true before the change
    // and after it: an in-date Saver in the hands of an 18-year-old is valid, and appearance is not
    // a check. Cards issued under the old rule are still in circulation until Aug 2027 and simply
    // expire earlier — the instruction does not change for them either.
    const body = rcCard('rc-1617');
    assert.match(body, /18-year-old can hold a valid Saver/i,
        'the Saver card no longer states that an 18-year-old can hold a valid one');
    assert.match(body, /expiry date|check the expiry/i);
});

test('railcard: nobody is asked to judge age, disability or eligibility by appearance', () => {
    // Removed rather than softened (v20.38). It is wrong on FOUR products — 16-25 and 26-30 both
    // outlive their upper age, the Saver does too since Aug 2026, and F&F keeps discounting a child
    // who turns 16 mid-card — and on the Disabled Persons Railcard it asks for a judgement no
    // gateline should be making at all.
    for (const bad of [
        /age looks right/i,
        /eligibility looks right/i,
        /looks right for the card/i,
        /check (?:the )?age\/eligibility/i,
    ]) {
        assert.doesNotMatch(RC_TEXT_LIVE, bad, `appearance-based checking has returned (${bad})`);
    }
    assert.match(RC_TEXT, /never (?:assess|judge)|don't judge validity by how old/i,
        'the page must positively say NOT to infer invalidity from appearance — dropping the old ' +
        'instruction silently leaves the habit in place');
});

test('railcard: the forgotten-Railcard rule carries no unsupported deadline', () => {
    assert.doesNotMatch(RC_TEXT, /within 28 days/i,
        'the 28-day forgotten-Railcard claim is back. No source supports it; Chiltern\'s Passenger ' +
        'Charter allows one claim per customer in a 12-month period, with no deadline stated.');
    assert.match(RC_TEXT, /12[- ]month period/i);
});

test('railcard: the three kinds of morning rule stay distinguishable', () => {
    // The defect this prevents is subtle and was the page's second-worst: rendering a fare-controlled
    // card (Family & Friends, Senior, GroupSave) with a clock time makes it look like a fixed cutoff,
    // which is how "~10:00" and "~09:30" got invented for products that have no Railcard time at all.
    // Each card's own When token, read in the card itself (`rcCard`): a 4000-character slice found Two
    // Together's "09:30" in GroupSave, so a broken Two Together window passed (audit T1, 16 Dec 2026).
    const FIXED = {
        'rc-twotogether': /⊘ <strong>04:30&ndash;09:29<\/strong> Mon&ndash;Fri/,
        'rc-gold': /⊘ <strong>04:30&ndash;09:29<\/strong> Mon&ndash;Fri/,
        'rc-network': /⊘ before <strong>10:00<\/strong> Mon&ndash;Fri/,
    };
    for (const [id, window] of Object.entries(FIXED)) {
        assert.match(rcCard(id), window, `${id} must state its fixed Railcard cutoff in its own When row`);
    }
    for (const id of ['rc-ff', 'rc-senior', 'rc-groupsave']) {
        const card = rcCard(id);
        assert.match(card, /Follows the <strong>Off-Peak<\/strong>/,
            `${id} is fare-controlled and must say it follows the Off-Peak fare`);
        assert.doesNotMatch(card, /around <strong>\d\d:\d\d/,
            `${id} has re-acquired an invented "around HH:MM" Railcard cutoff. It has no Railcard ` +
            'time of its own — the ticket decides, and the direction decides the ticket.');
    }
});

// The quick check said "there are only three kinds of morning rule" over five boxes: four kinds, and a
// concession with no blanket rule (whole-app check, Nov 2026). The number is held to the boxes.
test('railcard: the quick check counts the kinds of morning rule it shows', () => {
    const quick = RC_HTML.slice(RC_HTML.indexOf('id="rc-quick"'), RC_HTML.indexOf('id="rc-mornings"'));
    const kinds = [...quick.matchAll(/class="qc-group (qc-[a-z]+)"/g)].map(m => m[1]);
    assert.ok(kinds.length >= 4 && kinds.includes('qc-other'), `the quick check's boxes were read as ${kinds.join(', ')} — re-anchor this test`);
    const said = quick.replace(/<[^>]+>/g, '').match(/There are (?:only )?(\w+) kinds of morning rule/)?.[1];
    const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    assert.equal(WORDS.indexOf(said ?? ''), kinds.filter(k => k !== 'qc-other').length,
        `the quick check says "${said}" kinds of morning rule over the boxes ${kinds.join(', ')} (the last, qc-other, has no blanket rule)`);
});

test('railcard: the Marylebone morning panel is directional and disclaims itself', () => {
    const panel = RC_HTML.slice(RC_HTML.indexOf('class="myb-panel"'), RC_HTML.indexOf('class="key"'));
    assert.match(panel, /arrive after 10:00/i, 'inbound rule missing');
    assert.match(panel, /04:29&ndash;08:30|04:29–08:30/, 'outbound south-of-Banbury rule missing');
    assert.match(panel, /Banbury &amp; north[\s\S]{0,300}No morning restriction/i,
        'the "Banbury and north has no morning restriction" row is the one most likely to be ' +
        'dropped as an edge case, and it is the one that most often applies on our route');
    assert.match(panel, /11:30/, 'the Super Off-Peak inbound threshold is missing');
    // It is a Chiltern ticket rule, and must never read as a national Railcard rule.
    assert.match(panel, /ticket’s rule, not the Railcard’s/i);
    assert.match(panel, /retail system/i);
});

test('railcard: the legend separates the DISCOUNT from the ticket', () => {
    // The old legend said "£ = travel OK, but a minimum fare applies", which reads as though the
    // Railcard settles whether somebody may travel. It does not — it settles the price.
    assert.doesNotMatch(RC_TEXT, /£\s*=\s*travel OK/i);
    assert.match(RC_TEXT, /None of these says the passenger cannot travel/i,
        'the legend must state that a missing discount is not a bar on travel');
});

test('railcard: photocard rules stay scoped to the formats that need them', () => {
    // Over-generalising these refuses valid holders: the separate Photocard applies to 16-25 and
    // Two Together only where the PHYSICAL card was bought AT A STATION, and always for HM Forces.
    for (const id of ['rc-1625', 'rc-twotogether']) {
        assert.match(rcCard(id), /bought at a station<\/strong>|<strong>bought at a station/i,
            `${id}: the separate Photocard requirement must stay scoped to a station-bought physical card`);
    }
    const forces = rcCard('rc-forces');
    assert.match(forces, /Photocard is mandatory|Photocard <strong>always<\/strong>/i);
});

test('railcard: First Class is answered per card, never in one blanket sentence', () => {
    assert.doesNotMatch(RC_TEXT, /Most cards give the same 1\/3 off/i,
        'the blanket First Class claim is back — it hid too many exceptions to be useful');
    // Every substantive product card carries its own Class row.
    for (const id of ['rc-1617', 'rc-1625', 'rc-2630', 'rc-disabled', 'rc-ff', 'rc-gold',
                      'rc-forces', 'rc-network', 'rc-senior', 'rc-twotogether', 'rc-veterans', 'rc-groupsave']) {
        // Bounded by the card itself: a 4000-character slice found the NEXT card's Class row, so
        // deleting Disabled Persons' passed (audit T2, 16 Dec 2026).
        assert.match(rcCard(id), /<span class="rc-lbl">Class<\/span>/,
            `${id} has no Class row — First Class is exactly the kind of rule that must be per-product`);
    }
    // The two that are genuinely Standard-only must say so.
    assert.match(rcCard('rc-network'), /Standard Class only/i);
    // The 16-17 Saver's terms exclude First Class tickets outright. "Standard only on ordinary tickets"
    // read as though an Advance or a Season could be First (audit F4, 16 Dec 2026; rc-1617).
    assert.match(rcCard('rc-1617'), /no First Class discount/i);
    assert.doesNotMatch(RC_TEXT, /Standard (?:only )?on ordinary tickets/i,
        'the 16-17 Saver has no First Class discount on ANY ticket — "on ordinary tickets" invites the opposite');
});

test('railcard: every substantive card carries evidence (FIP/Rangers coverage standard)', () => {
    // The gap this closes: 6 of 13 cards had no source relationship at all, which put the Railcard
    // guide behind both its siblings on the page with the highest refusal risk.
    const ids = [...RC_HTML.matchAll(/<div class="rc[^"]*" id="(rc-[a-z0-9-]+)"/g)].map(m => m[1]);
    assert.ok(ids.length >= 12, `expected >= 12 product cards, found ${ids.length}`);
    for (const id of ids) {
        const open = RC_HTML.slice(RC_HTML.indexOf(`id="${id}"`));
        assert.match(open.slice(0, open.indexOf('>') + 1), /data-guide-source="/,
            `${id} has no data-guide-source — every substantive card must be evidenced`);
    }
});

// RAILCARD: THE LINE-BY-LINE AUDIT, 16 DEC 2026

test('railcard: every place that says who travels on Family & Friends keeps the under-5 exception', () => {
    // Three places required "a child aged 5–15" and the Under-5s gotcha said the opposite — the terms
    // side with the gotcha (rc-ff-under5): an under-5 on a discounted child ticket unlocks the adult
    // discount. A member working the check steps refused a cardholder travelling with a 3-year-old on a
    // child ticket, which the page itself calls the worse mistake.
    const who = rcCard('rc-ff').match(/<span class="rc-lbl">Who<\/span>([\s\S]*?)<\/div>/)?.[1] ?? '';
    const gotcha = RC_HTML.match(/<span class="gotcha-tag">Family &amp; Friends<\/span>([\s\S]*?)<\/div>/)?.[1] ?? '';
    const step4 = RC_HTML.match(/check-num">4<\/div>([\s\S]*?)<\/div>/)?.[1] ?? '';
    for (const [where, html] of /** @type {const} */ ([['the card\'s Who row', who], ['the Family & Friends gotcha', gotcha], ['check step 4', step4]])) {
        assert.ok(html, `premise: ${where} was not found — re-anchor this test`);
        const said = rcText(html);
        assert.match(said, /5–15/, `premise: ${where} no longer names the 5–15 child — re-read this test`);
        assert.match(said, /under-5 with a discounted child ticket/i,
            `${where} requires a child aged 5–15 and drops the under-5 exception (rc-ff-under5): "${said.slice(0, 140)}"`);
    }
});

test('railcard: the Anytime Day Travelcard minimum is every Railcard\'s, not Network\'s', () => {
    // The page called the £23.60 "Network's" in four places, and gave Senior, Two Together and Family &
    // Friends "no adult minimum" — every product page sets it (rc-travelcard-min). Understating a minimum
    // accepts an underpriced ticket, the worse direction (guide-pages.md → "Direction of failure").
    assert.doesNotMatch(RC_TEXT, /Network['’]s(?: own)? (?:£1 child and )?£23\.60/i,
        'the £23.60 Anytime Day Travelcard minimum is described as Network\'s alone again');
    assert.doesNotMatch(RC_TEXT, /Network['’]s child and Travelcard minimums/i);
    assert.doesNotMatch(RC_TEXT, /\bno adult minimum\b/i,
        '"no adult minimum" — the Travelcard minimum still applies to these cards; say "no general adult minimum"');
    assert.match(rcText(RC_HTML.match(/<div class="gotcha" data-guide-source="[^"]*\brc-travelcard-min\b[^"]*">([\s\S]*?)<\/div>/)?.[1] ?? ''),
        /every Railcard[\s\S]*Anytime Day Travelcard[\s\S]*£23\.60 on most[\s\S]*HM Forces and the Gold Card/i,
        'the Minimum fare gotcha must state the Travelcard minimum as every Railcard\'s, £23.60 on most, and name the two that set their own');
    const senior = rcText(rcCard('rc-senior').match(/<span class="rc-sub">([\s\S]*?)<\/span>/)?.[1] ?? '');
    assert.match(senior, /^No general minimum fare \(an Anytime Day Travelcard still has one\)/i);
    // The 16–17 Saver's and the Disabled Persons' still said "no minimum fare" eleven days after Senior's was put right.
    assert.doesNotMatch(RC_TEXT, /\bno minimum fare\b/i, 'no Railcard is without one: say "no general minimum fare", and that an Anytime Day Travelcard still has one');
    for (const id of ['rc-1617', 'rc-disabled']) assert.match(rcText(rcCard(id)), /no general minimum fare An Anytime Day Travelcard still has one/i, id);
});

test('railcard: Jobcentre Plus asserts no time rule its source does not publish', () => {
    // Its source gives only "a 50% discount on selected rail tickets" (rc-jcp). Green means "any time" on
    // this page, and the card wore it, over a When row reading "No Railcard morning rule", beside a quick
    // check that deliberately kept it out of the any-time group; and two rows (format, companions) had no
    // source at all. Navy, as GroupSave is: a card whose rule is the ticket's.
    const open = RC_HTML.match(/<div class="(rc[^"]*)" id="rc-jcp"/)?.[1] ?? '';
    assert.match(open, /\brc-navy\b/, `the Jobcentre Plus card is "${open}" — the green default stripe asserts "any time", which no source says`);
    const card = rcCard('rc-jcp');
    assert.doesNotMatch(card, /class="rc-val green"/, 'a green When value asserts "any time" for Jobcentre Plus');
    assert.match(rcText(card), /No Railcard time rule published/i);
    assert.doesNotMatch(rcText(card), /Physical only|Cardholder only/i, 'an unsourced Jobcentre Plus row is back (rc-jcp names neither)');
});

// THE RANGERS GUIDE STATES ITS RANGE THE SAME WAY (whole-app check, Dec 2026): changing its banner's
// "August–December" to "July–December" passed, so the one test reads both pages.
for (const [guide, file] of /** @type {const} */ ([['railcard', 'railcard-guide.html'], ['rangers', 'rangers-guide.html']])) {
    test(`${guide}: the banner's and footer's checked range is the register's`, () => {
        // "Sources checked July–November 2026" is split by <span class="keep-range">, so the checked-date
        // scanner never reads it. The first re-review of a July row made "July" an over-claim and nothing
        // failed (audit T3). The range is the oldest and newest Reviewed month of the guide's rows.
        const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const reviewed = rows.filter(r => r.Guide === guide).map(r => r.Reviewed).sort();
        const [first, last] = [reviewed[0], reviewed.at(-1)];
        const [from, to] = [first, last].map(r => ({ month: MONTHS[Number(r.slice(5)) - 1], year: r.slice(0, 4) }));
        // One year is said once, after the months; a range across New Year says both ("November 2026–February 2027").
        const range = from.year === to.year ? `${from.month}–${to.month} ${to.year}` : `${from.month} ${from.year}–${to.month} ${to.year}`;
        const said = [...rendered(file).matchAll(/<span class="keep-range">([^<]+)<\/span>( \d{4})?/g)].map(m => m[1] + (m[2] ?? '')).filter(s => / \d{4}$/.test(s));
        assert.equal(said.length, 2, `premise: the banner and the footer each state a range (found ${said.length})`);
        for (const s of said) assert.equal(s, range, `the page says "Sources checked ${s}"; the ${guide} rows were reviewed ${first} to ${last}`);
        // The head comment is the one thing here that IS a comment, so it is read from the file itself.
        const head = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').slice(0, 400);
        assert.match(head, /^<!DOCTYPE html>\s*<!--/i, 'premise: the page opens with its head comment');
        assert.ok(head.includes(range), 'the head comment states a different range from the page');
    });
}

test('railcard: the quick check lists each card under the kind its own When row shows', () => {
    // No test read `.qc-cards` (audit T5): moving a card's rule, or adding a card with no group, passed.
    // Each card's When token decides its kind; the quick check must list exactly those cards, and a fixed
    // cutoff's time must be the card's own (audit T4 — the page states each window twice).
    const KIND_OF = (/** @type {string} */ card) =>
        /class="rc-val green"/.test(card) ? 'qc-none'
            : /class="rc-cutoff amber">£ min fare/.test(card) ? 'qc-min'
                : /class="rc-cutoff (?:amber|red)">⊘/.test(card) ? 'qc-fixed'
                    : /class="rc-cutoff fare"/.test(card) ? 'qc-fare' : 'qc-other';
    const NAME_OF = (/** @type {string} */ card) => rcText(card.match(/class="rc-name"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '');
    const ids = [...RC_HTML.matchAll(/<div class="rc(?: [^"]*)?" id="(rc-[a-z0-9-]+)"/g)].map(m => m[1]);
    /** @type {Record<string, string[]>} */
    const expected = {};
    for (const id of ids) (expected[KIND_OF(rcCard(id))] ??= []).push(NAME_OF(rcCard(id)));
    const quick = RC_HTML.slice(RC_HTML.indexOf('id="rc-quick"'), RC_HTML.indexOf('id="rc-mornings"'));
    for (const [, kind, list] of quick.matchAll(/class="qc-group (qc-[a-z]+)">[\s\S]*?<div class="qc-cards">([\s\S]*?)<\/div>/g)) {
        const named = list.split('&middot;').map(n => rcText(n.replace(/<strong>\d\d:\d\d<\/strong>/g, '')));
        assert.deepEqual([...named].sort(), [...(expected[kind] ?? [])].sort(), `the quick check's ${kind} group lists ${named.join(', ')}`);
        delete expected[kind];
    }
    assert.deepEqual(expected, {}, 'a card\'s kind has no quick-check group');
    // A fixed cutoff's time in the quick check is where its card's window ends.
    for (const m of quick.matchAll(/(Two Together|Annual Gold Card|Network) <strong>(\d\d:\d\d)<\/strong>/g)) {
        const id = { 'Two Together': 'rc-twotogether', 'Annual Gold Card': 'rc-gold', Network: 'rc-network' }[m[1]] ?? '';
        const w = rcCard(id).match(/⊘ (?:before <strong>(\d\d:\d\d)|<strong>\d\d:\d\d&ndash;(\d\d):(\d\d))/);
        assert.ok(w, `premise: ${id} has a ⊘ window`);
        const ends = w[1] ?? `${w[2]}:${String(Number(w[3]) + 1).padStart(2, '0')}`;
        assert.equal(m[2], ends, `the quick check gives ${m[1]} ${m[2]}; its card's window ends at ${ends}`);
    }
});

test('railcard: every fare figure on the page is one of the figures the register holds', () => {
    // £12 is stated six times, £13 four, £1 seven, £23.60 four (audit T4). A figure changed in some places
    // and not others leaves a figure this list does not hold. Change a figure everywhere, its row, and here.
    const FIGURES = new Set(['£1', '£12', '£13', '£23.60']);   // rc-minfare, rc-network-area, rc-travelcard-min, rc-child-60
    const rules = rcText(RC_HTML.replace(/<span data-gs-example>[\s\S]*?<\/span>/g, ''));   // a worked example's sums are no rule
    const found = new Set([...rules.matchAll(/£\d+(?:\.\d\d)?/g)].map(m => m[0]));
    assert.deepEqual([...found].filter(f => !FIGURES.has(f)), [], 'a fare figure the register does not hold');
    for (const f of FIGURES) assert.ok(found.has(f), `premise: the page no longer states ${f} — update this list`);
});

test('railcard: each card with a minimum fare gives its own, and its own July and August', () => {
    // The set above passes when two of its figures change places, and a card that says £12 for £13 has a colleague refuse the wrong ticket (rc-minfare).
    const of = (/** @type {string} */ id) => { const t = rcText(rcCard(id)); return [/(£1[23])\b/.exec(t)?.[1], /waived all July|no July\/August waiver/.exec(t)?.[0]]; };
    const WAIVED = 'waived all July', NEVER = 'no July/August waiver';
    assert.deepEqual(Object.fromEntries(['rc-1625', 'rc-2630', 'rc-forces', 'rc-veterans', 'rc-network'].map(id => [id, of(id)])),
        { 'rc-1625': ['£12', WAIVED], 'rc-2630': ['£12', NEVER], 'rc-forces': ['£12', WAIVED], 'rc-veterans': ['£12', WAIVED], 'rc-network': ['£13', undefined] });
    const peaks = [...RC_TEXT.matchAll(/16:00[–-](\d\d:\d\d)/g)].map(m => m[1]);   // rc-myb-offpeak: the evening's, in both places
    assert.deepEqual(peaks, ['19:00', '19:00']);
});

test('railcard: the Senior class row cites its own source and keeps the retail system as the fallback', () => {
    // Owner's call O2 (16 Dec 2026): the product page lists Standard AND First Class (rc-senior-class). A
    // claim that loosens a restriction keeps "check the retail system" beside it.
    const row = rcCard('rc-senior').match(/<div class="rc-row"[^>]*>\s*<span class="rc-lbl">Class<\/span>[\s\S]*?<\/div>/)?.[0] ?? '';
    assert.match(row, /data-guide-source="rc-senior-class"/);
    assert.match(rcText(row), /Standard and First Class/);
    assert.match(rcText(row), /check the retail system/i);
});

test('railcard: the checking sequence starts with the ticket, not the Railcard', () => {
    const steps = RC_HTML.slice(RC_HTML.indexOf('class="check"'), RC_HTML.indexOf('class="photo-note"'));
    const first = steps.slice(0, steps.indexOf('check-num">2'));
    assert.match(first, /Check the ticket first/i,
        'step 1 must be the ticket. Opening on the Railcard trains the eye on the discount and ' +
        'quietly assumes the ticket is fine — most of what is wrong at this gateline is the ticket.');
    assert.doesNotMatch(RC_TEXT, /Same checks whether/i,
        'selling and gateline are different jobs — before travel it can still be fixed, after it cannot');
});

// THE OPERATORS RAIL STAFF TRAVEL NAMES AS OUTSIDE FIP ARE ON THE CARDS (owner, 10 Nov 2026). Seven country
// pages publish a "Non FIP operators" list — France, Austria, Italy and Norway, and Czechia, Slovakia and
// Denmark, which this comment said were not there until the guides audit of 16 Dec 2026 found the three boxes
// unguarded — and the cards carried none of it: a member planning a trip to Rome, Vienna, Nice or the Flåm
// line had no way to learn from the guide that the train in front of them takes no coupon. Each list now sits
// in its own box, inside its own country's card, certified by its own row. The names are the pages' own; a box
// that loses one, or moves to another card, fails here. A page that says "including" is not exhaustive, and the
// box says so ('not complete').
test('fip: the operators Rail Staff Travel names as outside FIP are on their country cards', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const text = (/** @type {string} */ s) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    /** @type {Record<string, string[]>} card id → the names its box must carry */
    const NAMED = {
        'country-it': ['Italo', 'Circumflegrea', 'Circumvesuviana', 'Cumana', 'Naples–Aversa', 'Trenord', 'Ferrovie Sud Est',
            'ARST', 'Frecciarossa between Paris and Italy', 'Leonardo Express', 'Trinacria Express', 'Treni Turistici'],
        'country-at': ['WESTbahn', 'CAT', 'Wiener Lokalbahn', 'NÖVOG', 'Graz–Köflacher Bahn', 'Steiermärkische Landesbahnen',
            'Salzburger Lokalbahn', 'Pinzgauer Lokalbahn', 'Zillertalbahn', 'Achenseebahn', 'Montafonerbahn', 'not complete'],
        'country-fr': ['OUIGO', 'Train Classique', 'TGV OUIGO Spain', 'ZOU', 'Transdev', 'Corsica'],
        'country-no': ['Flåmsbana', 'Ofoten Line', 'Fløibanen', 'Vy’s buses', 'Vy Tåg Sverige', 'SJ Sverige'],
        'country-cz': ['RegioJet', 'Leo Express', 'GW Train Regio', 'Desná Railway (Arriva Morava)', 'Die Länderbahn', 'JHMD', 'not complete'],
        'country-sk': ['RegioJet', 'LEO Express', 'Čiernohronská', 'not complete'],
        'country-dk': ['Øresundståg', 'DSB’s buses', 'Lokaltog A/S', 'Midtjyske Jernbaner A/S', 'Nordjyske Jernbaner A/S'],
        // Five more pages publish a list, read 25 Dec 2026. Germany's table runs to dozens: the box gives three and says so.
        'country-nl': ['Hoekse Lijn', 'Arriva Netherlands', 'Breng', 'Connexxion', 'Keolis Nederland', 'Qbuzz', 'Abellio Rail NRW', 'not a complete list'],
        'country-de': ['European Sleeper', 'Leo Express', 'Flixtrain', 'Abellio', 'National Express', 'not a complete list'],
        'country-es': ['Avlo', 'Ouigo España', 'Iryo', 'RENFE’s buses', 'Ferrocarril de Sóller', 'SFM', 'FGV', 'FGC', 'Madrid, Barcelona, Bilbao, Palma, Seville and Valencia'],
        'country-pt': ['Fertagus', 'Lisbon, Porto and Mirandela', 'Lisbon and Barreiro'],
        'country-ro': ['Regio Călători', 'Transferoviar Călători (TFC)', 'Via Terra', 'not complete'],
    };
    // AN OPERATOR THE PAGE DOES NOT NAME IS NEVER IN THE RED BOX (owner, 16 Dec 2026). Denmark's card named
    // GoCollective, which RST's Denmark page does not. Removing the warning would loosen it on an absence, so it is
    // a check line OUTSIDE the box, certified by a Tip row — and it must not drift back in as a rule.
    const NOT_IN_THE_BOX = { 'country-dk': ['GoCollective'] };
    for (const [cardId, names] of Object.entries(NOT_IN_THE_BOX)) {
        const card = html.match(new RegExp(`<details id="${cardId}"[\\s\\S]*?</details>`))?.[0] ?? '';
        const box = card.match(new RegExp(`<div[^>]*data-guide-source="fip-${cardId.slice(-2)}-nonfip"[^>]*>[\\s\\S]*?</div>`))?.[0] ?? '';
        const check = card.match(/<p[^>]*data-guide-source="fip-dk-check"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '';
        for (const name of names) {
            assert.ok(box && !text(box).includes(name), `#${cardId}: "${name}" is in the "FIP not valid" box, and no source names it there`);
            assert.match(text(check), new RegExp(`${name}[\\s\\S]*ask before you board`), `#${cardId}: the check line for "${name}" is gone — a warning removed on an absence`);
        }
    }
    assert.equal(rows.find(r => r.ID === 'fip-dk-check')?.Class, 'Tip', 'the GoCollective line is advice, so its row is a Tip');
    for (const [cardId, names] of Object.entries(NAMED)) {
        const card = html.match(new RegExp(`<details id="${cardId}"[\\s\\S]*?</details>`));
        assert.ok(card, `#${cardId} is missing`);
        const row = `fip-${cardId.slice(-2)}-nonfip`;
        const box = card[0].match(new RegExp(`<div[^>]*data-guide-source="${row}"[^>]*>[\\s\\S]*?</div>`));
        assert.ok(box, `#${cardId} has no box certified by ${row} — the operators its page names are not on the card`);
        assert.match(text(box[0]), /Other operators — FIP not valid/, `${row}'s box lost its heading`);
        for (const name of names) {
            assert.ok(text(box[0]).includes(name), `#${cardId}: "${name}" is named by Rail Staff Travel as outside FIP, and the box no longer says so`);
        }
    }
});

// A NON-MEMBER LOOKS LIKE ONE IN THE JUMP LIST TOO (guides audit, 16 Dec 2026). The country jump list mutes the
// chip of a card that is not a FIP member (`.not-fip`): Kosovo, Sweden and Finland were, and Latvia — "not a FIP
// member" in its own title — was not, so in the one list a reader scans it looked like a member. Both ways: a
// non-member's chip is muted, and a member's is not. A card is a non-member when its title says so, it is a
// not-FIP card, or it wears a red tag saying it has no FIP operator / is not in FIP.
test('fip: the jump list mutes exactly the chips of the cards that are not FIP members', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const jump = html.match(/<div class="country-jump">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const chips = [...jump.matchAll(/<a href="#(country-[a-z]+)"([^>]*)>/g)];
    assert.ok(chips.length >= 30, `found ${chips.length} jump chips — re-anchor this test`);
    const cardOf = (/** @type {string} */ id) => html.match(new RegExp(`<(details|div) id="${id}"[^>]*>[\\s\\S]*?</\\1>`))?.[0] ?? '';
    const NON_MEMBER = /not a FIP member|class="[^"]*\bnot-fip-card\b|<span class="tag tag-no">[^<]*(?:not in FIP|No [^<]*FIP operator)/;
    const wrong = chips.flatMap(([, id, attrs]) => {
        const card = cardOf(id);
        assert.ok(card, `#${id}: a jump chip with no card`);
        const nonMember = NON_MEMBER.test(card), muted = /class="[^"]*\bnot-fip\b/.test(attrs);
        return nonMember === muted ? [] : [`#${id}: ${nonMember ? 'not a member, and its chip is not muted' : 'a member, and its chip is muted'}`];
    });
    assert.deepEqual(wrong, [], 'the jump list tells a reader the wrong thing about membership');
    assert.ok(chips.filter(([, , a]) => /\bnot-fip\b/.test(a)).length >= 4, 'premise: Kosovo, Latvia, Sweden and Finland are muted');
});

// A HIGH-RISK BLOCK CITES ITS SOURCE, OR SAYS WHY NOT (guides audit, 16 Dec 2026). The two-way contract above checks
// only the blocks that already cite a row and the rows that exist, so the whole Eurostar Red section and the Eurostar
// Premier box sat uncited while saying "not bookable on any FIP fare" and "Coupons: not accepted". On the FIP guide,
// every red box, and every place the words refuse something, must sit inside a block that cites a row (or carries
// `data-guide-source-exempt="<why>"`).
test('fip: every red box and every refusal sits inside a block that cites its source', () => {
    const html = readFileSync(new URL('./fip-guide.html', REPO_ROOT_URL), 'utf8')
        .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
    const blocks = [...html.matchAll(/<([a-z]+)\b[^>]*\bdata-guide-source(?:-exempt)?="[^"]+"[^>]*>/g)];
    const cited = (/** @type {number} */ at) => blocks.some(b => (b.index ?? 0) <= at && openAt(html, b, at));
    const body = html.slice(html.indexOf('<main'));
    const offset = html.indexOf('<main');
    const places = [
        ...[...body.matchAll(/<div class="box box-red\b[^"]*"[^>]*>/g)].map(m => ({ at: (m.index ?? 0) + offset + 1, what: m[0] })),
        ...[...body.matchAll(/\b(?:not valid|not accepted|cannot be booked|not bookable|not available on any FIP)\b/gi)]
            .filter(m => !/<[^>]*$/.test(body.slice(Math.max(0, (m.index ?? 0) - 200), m.index)))   // words, not an attribute
            .map(m => ({ at: (m.index ?? 0) + offset, what: `"${m[0]}" — ${body.slice(Math.max(0, (m.index ?? 0) - 60), (m.index ?? 0) + 40).replace(/<[^>]+>|\s+/g, ' ').trim()}` })),
    ];
    assert.ok(places.length > 20, `found ${places.length} red boxes and refusals — re-anchor this test`);
    const bare = places.filter(p => !cited(p.at)).map(p => `line ${html.slice(0, p.at).split('\n').length}: ${p.what}`);
    assert.deepEqual(bare, [], 'a refusal on the FIP guide with no source behind it');
});

// A SUMMARY NAMES ONLY THE MARKERS THE PAGE SHOWS (whole-app check, Nov 2026)
// The Railcard banner said its one unsourced line "is marked Draft", and nothing on the page says Draft: the line
// reads "not established". Both footers said "each card's own pill gives its date", over three Railcard cards with
// no pill at all and a Rangers card whose pill is its source conflict. A summary that names a marker the page does
// not show, or promises one to every card when some go without, sends a reader looking for what is not there.
test('railcard: the banner names its draft the way the draft line itself reads', () => {
    const banner = bannerOf(RC_HTML.replace(/<!--[\s\S]*?-->/g, ' '), 'railcard-guide.html');
    const drafts = [...RC_HTML.matchAll(/<div class="[^"]*\brc-unsourced\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g)].map(m => m[1]);
    assert.ok(drafts.length, 'premise: the Railcard guide has a draft line (`rc-unsourced`)');
    const quoted = [...banner.matchAll(/<em>([^<]+)<\/em>/g)].map(m => m[1]);
    assert.ok(quoted.length, 'the banner no longer says how its draft line is marked');
    for (const q of quoted) {
        assert.ok(drafts.some(d => d.includes(q)), `the banner says the draft is marked "${q}", which no draft line on the page says`);
    }
});

test('a guide\'s footer promises each card a dated pill only when every card has one', () => {
    const DATED = /[Cc]hecked(?:&nbsp;|\s)+·(?:&nbsp;|\s)+[A-Z][a-z]{2}(?:&nbsp;|\s)+\d{4}/;
    for (const [file, top] of /** @type {const} */ ([['railcard-guide.html', 'rc-top'], ['rangers-guide.html', 'rr-top']])) {
        const html = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
        const tops = [...html.matchAll(new RegExp(`<div class="${top}">([\\s\\S]*?)</div>`, 'g'))].map(m => m[1]);
        assert.ok(tops.length >= 8, `${file}: found ${tops.length} card tops — the scan is wrong`);
        const undated = tops.filter(t => !DATED.test(t)).map(t => (t.match(/role="heading"[^>]*>([^<]+)</)?.[1] ?? '?').trim());
        const foot = html.match(/<div class="foot">([\s\S]*?)<\/div>/)?.[1] ?? '';
        assert.ok(foot, `${file}: no footer found`);
        if (undated.length) {
            assert.doesNotMatch(foot.replace(/<[^>]+>/g, ''), /\beach card\b[^.;]*\bdate\b/i,
                `${file}: the footer gives every card its own date, and these show none: ${undated.join(', ')}`);
        }
    }
});

// THE PAY CALCULATOR GUIDE'S RATES AND PAYSLIP LINES ARE THE CALCULATOR'S (guides audit, 16 Dec 2026). Each pay type
// in the guide states a multiplier and the line it prints as on a payslip — a pay claim on a staff-facing page — and
// nothing compared either with anything: "Sunday Working 1.5×" mutated to "1.25×" passed every suite (the e2e reads
// the badge's COLOURS only). So each `.pay-item` is read here, and its rate is compared with what `computeGross` pays
// for one hour of that kind at a basic rate of 1 (the maths itself, not a constant beside it), and its payslip line
// with `.claude/rules/paycalc.md` → "Payslip line names", the table that file calls the source of truth — parsed,
// never retyped. The same for the two percentages the guide states: the Holiday Pay Premium and the Postgraduate Loan.
test('the Pay Calculator Guide\'s rates and payslip lines are the calculator\'s own', async () => {
    const { computeGross, HPP_PERCENT, SL_BY_YEAR } = await import('../paycalc-calc.js');
    const html = readFileSync(new URL('./paycalc-guide.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const rules = readFileSync(new URL('./.claude/rules/paycalc.md', REPO_ROOT_URL), 'utf8');
    const table = rules.slice(rules.indexOf('## Payslip line names'));
    /** The payslip line paycalc.md gives an in-app item. @param {string} item */
    const lineFor = (item) => table.match(new RegExp(`^\\| ${item.replace(/[()]/g, '\\$&')} \\| \`([^\`]+)\``, 'm'))?.[1];
    const one = computeGross({ effContr: 10, rate: 1, satHrs: 1, bhHrs: 1, bhOtHrs: 1, oHrs: 1, rHrs: 1, sHrs: 1, bHrs: 1,
        peerDays: 1, otherAdj: 0, london: 0 });
    // Guide row → what one hour of it pays (× basic), and its row in paycalc.md's table (null: no line of its own).
    const ROWS = {
        'Rostered Saturday': [one.gBasicSat, 'Saturday (rostered)'],
        'Sunday Working': [one.gSunday, 'Rest Day Working — Sunday'],
        'Bank Holiday Rostered': [one.gBankHol, 'Bank Holiday worked (rostered)'],
        'Bank Holiday Overtime': [one.gBhOt, 'Bank Holiday overtime'],
        'Overtime': [one.gOvertime, 'Overtime'],
        'Rest Day Working': [one.gRdw, 'Rest Day Working'],
        'Boxing Day Working': [one.gBoxing, 'Boxing Day'],
        'Peer Training': [one.gPeer, null],
    };
    const items = [...html.matchAll(/<div class="pay-item">([\s\S]*?)<\/div><\/div>/g)].map(m => m[1]);
    const seen = [];
    for (const item of items) {
        const name = item.match(/<span class="pay-name">([^<]+)</)?.[1].trim() ?? '?';
        const rate = item.match(/<span class="pay-rate[^"]*">([^<]+)</)?.[1].trim() ?? '';
        const code = item.match(/<span class="pay-slip"><code>([^<]+)<\/code>/)?.[1];
        assert.ok(Object.hasOwn(ROWS, name), `the guide's pay type "${name}" has no row in this test — add what the calculator pays for it`);
        const [pays, rulesItem] = ROWS[/** @type {keyof typeof ROWS} */ (name)];
        seen.push(name);
        if (name === 'Peer Training') {
            assert.equal(rate, `+${pays} hrs`, `Peer Training: the guide says "${rate}"; the calculator adds ${pays} hours at basic per day`);
            assert.equal(code, undefined, 'Peer Training: the calculator pays it as basic pay, which has no payslip line of its own');
            continue;
        }
        const stated = Number(rate.replace(/×$/, ''));
        assert.ok(rate.endsWith('×') && Number.isFinite(stated), `${name}: "${rate}" is not a multiplier the test can read`);
        assert.equal(stated, pays, `${name}: the guide says ${rate}; the calculator pays ${pays}× basic for an hour of it`);
        const line = lineFor(/** @type {string} */ (rulesItem));
        assert.ok(line, `paycalc.md's payslip table has no row "${rulesItem}" — the scan is wrong`);
        assert.equal(code, line, `${name}: the guide's payslip line "${code}" — paycalc.md says the payslip prints "${line}"`);
        assert.equal(Number(table.match(new RegExp(`^\\| ${rulesItem.replace(/[()]/g, '\\$&')} \\|[^|]+\\| ([\\d.]+)×`, 'm'))?.[1]), pays,
            `${name}: paycalc.md's rate column and the calculator disagree`);
    }
    assert.deepEqual(seen.sort(), Object.keys(ROWS).sort(), 'every pay type the calculator prices has its row in the guide, once');
    // The pension line the guide quotes twice, the Holiday Pay Premium's 7.69% and the Postgraduate Loan's 6%.
    const smart = lineFor('Pension contribution');
    assert.ok(smart && html.includes(smart), `the guide must quote the pension line as the payslip prints it: "${smart}"`);
    assert.match(html, new RegExp(`<strong>${HPP_PERCENT}</strong>`), 'the guide\'s Holiday Pay Premium percentage is HPP_FRACTION');
    // …and the one sentence in the calculator's own markup that states it (the scripts' read HPP_PERCENT).
    const page = readFileSync(new URL('./paycalc.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const stated = page.match(/\d+\.\d\d%/g) ?? [];
    assert.ok(stated.length > 0, 'premise: the Pay Calculator states the Holiday Pay Premium percentage');
    assert.deepEqual([...new Set(stated)], [HPP_PERCENT], 'every percentage paycalc.html states is the Holiday Pay Premium\'s');
    const pg = new Set(Object.values(SL_BY_YEAR).map(y => y.postgrad.r * 100));
    assert.equal(pg.size, 1, 'premise: one Postgraduate Loan rate in every tax year, which the guide states once');
    assert.match(html, new RegExp(`Postgraduate Loan</strong> \\(${[...pg][0]}%\\)`), 'the guide\'s Postgraduate Loan rate is the calculator\'s');
});
