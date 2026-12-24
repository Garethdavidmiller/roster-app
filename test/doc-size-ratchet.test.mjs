// @lane hygiene
/**
 * doc-size-ratchet.test.mjs — a document may not quietly get larger.
 * Run: node scripts/run-tests.mjs test/doc-size-ratchet.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHAT IT HOLDS ───────────────────────────────────────────────────────────────────────────────
 *
 * Every hand-read document — every `.md` under `docs/`, its sub-folders included except `docs/archive/`, the area rules (`.claude/rules/*.md`, loaded into a session
 * whenever their files are opened), the skills and `README.md` — carries a ceiling in CHARACTERS, set
 * a little above its size on the day it was measured (26 Nov 2026, after the documentation rounds
 * that took `docs/` and the rules from 1.88 MB to 1.63 MB). `CLAUDE.md` is not here: it has its own,
 * tighter total in `doc-parity.test.mjs` (contract 3bb), because it is loaded into EVERY session.
 *
 * It is the same RATCHET as `coordinator-ratchet.test.mjs`, one level up: the rule is not "no document
 * over N", which would fail on the day it landed and be waived; it is "no document gets worse
 * without somebody deciding it should".
 *
 * **`docs/archive/` is deliberately NOT capped** (1 Dec 2026). It is settled history, kept for the record and
 * never the authority (its README): a record of the past only grows, and nobody keeps it short or current. A
 * cap there would push the next story back into a live document, which is the growth this test exists to stop.
 * What a cap protects is the LIVE set a reader must keep true, so taking a finished story out (since 19 Dec
 * 2026 by deleting it, not archiving it: git keeps it) is how a live cap comes down.
 *
 * ── WHY IT EXISTS ───────────────────────────────────────────────────────────────────────────────
 *
 * The documents grew the way the code comments did — one incident story, one version stamp, one
 * finished plan left in place at a time, each reasonable alone. Nothing measured the total, so the
 * first anybody saw of it was a 137 KB file. Release history belongs in git log; a document holds
 * what is TRUE NOW and the rule that stops it being undone (CLAUDE.md → "Current file structure",
 * the three homes).
 *
 * ── WHEN IT FAILS ───────────────────────────────────────────────────────────────────────────────
 *
 * - **Over its cap:** first take OUT what has stopped being true or has become history — a finished
 *   plan, a "until v24 this did X" story, a fact also stated in a module header or another document.
 *   Only then, if the growth is real content, RAISE the cap in the same commit, with a one-line reason
 *   beside it. Raising is allowed; raising silently is what this prevents.
 * - **Too far under its cap:** a cap more than 1,000 characters (`SLACK`, one rounding step) above what
 *   the rule below gives must come down to that figure, or the saving is banked as room for the next story.
 * - **No cap at all:** a new document — give it one by the same rule.
 * - **A cap for a file that is gone:** delete the entry.
 *
 * ── THE RULE FOR A CAP ──────────────────────────────────────────────────────────────────────────
 *
 * The size in characters × 1.05, rounded UP to the next 1,000. About 5% of room: enough for a
 * correction or a new paragraph of rule, not for a new section. `FILE_INDEX.md` grows by a row and a
 * generated export line per new module, so it will need a raise now and then for a reason that is
 * real; the reason is then "N new modules".
 *
 * **The figures are written by `npm run ratchets:update`**: it lowers a cap the second test below would
 * refuse, gives a new document its cap, deletes a gone one's, and never raises one or touches its reason.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import {
    REPO_ROOT_URL, readRepoFile, countChars, docCapFor as capFor, docCapTooGenerous as tooGenerous,
    DOC_ARCHIVE as ARCHIVE, cappedDocuments as documents,
} from '../scripts/ratchet-rules.mjs';

// Tests live in test/ but address files from the repository root. How a document is measured (in
// characters), the rule for a cap, its SLACK, the archive exclusion and which documents are covered are
// scripts/ratchet-rules.mjs's, shared with `npm run ratchets:update` so the two cannot disagree.
/** Characters, not bytes: a £ or an em dash is one character a reader reads. */
const size = (/** @type {string} */ f) => countChars(readRepoFile(f, REPO_ROOT_URL));

/** @type {Record<string, number>} */
const CAPS = {
    '.claude/rules/admin.md':                11_000,
    '.claude/rules/calendar.md':             18_100,   // 21 Dec 2026: the bar's new decision (Travel in, Today out); before, 17 Dec: the Calendar check's
    '.claude/rules/css-tokens.md':           59_000,   // 7 Dec 2026: the chosen-fill rule narrowed to SOLID navy (a named tint allowed)
    '.claude/rules/guide-pages.md':          63_000,   // guides check 16 Dec 2026: new rules (2× text, forced colours, the back route, Railcard/Rangers/FIP owner's calls)
    '.claude/rules/nav-drawer.md':           12_000,
    '.claude/rules/notifications.md':        22_000,
    '.claude/rules/operations.md':            6_400,   // 23 Dec 2026: 6,350 -> 6,400, a day can be left as it is. The Booked leave on a new line card's row
    '.claude/rules/paycalc.md':              26_000,
    '.claude/rules/pwa.md':                   9_200,   // ← 21 Dec 2026: the retired-address redirect, a decision of the worker's own
    '.claude/rules/roster-data.md':          11_000,
    '.claude/rules/roster-import.md':        28_000,
    '.claude/rules/sessions.md':              6_000,
    '.claude/rules/staff-copy.md':           10_000,
    '.claude/skills/al-workbook/SKILL.md':    4_000,
    '.claude/skills/leaver/SKILL.md':         7_000,
    '.claude/skills/new-notice/SKILL.md':     8_000,   // 21 Dec 2026: each notice's @removeAfter tag replaces remembering the monthly cleanup (new content)
    '.claude/skills/new-starter/SKILL.md':   15_000,
    'README.md':                             19_600,   // 24 Dec 2026: RAISED 18,300 -> 19,600, how to read a red WebKit job and the rules lane's Java, moved from KNOWN_LIMITATIONS (which fell 15,000). 12 Dec 2026: "a stand-in must behave like what it stands in for" in "The test lanes"
    'design/satin/SATIN_DESIGN_LANGUAGE.md': 120_500,   // 23 Dec 2026: §3.5, how to add colour, with each page's measured share (owner's ask); 117,500 before it
    'docs/A11Y_BASELINE.md':                 16_000,
    'docs/AL_WORKBOOK.md':                   83_500,   // 12 Dec 2026: §12 gains a row per copy of the workbook
    'docs/ARCHITECTURE.md':                  19_500,   // 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/AUTH_AND_SESSIONS.md':             62_000,
    'docs/BRASS_PLAN.md':                    14_000,
    'docs/CALENDAR_DATA.md':                 16_600,   // 17 Dec 2026: invariants 3, 4, 11, 16, 17, 20 restated by the Calendar check (access gate on the leave read, no-answer keeps the own copy, months stamped as answered)
    'docs/DATA_MODEL.md':                    53_000,   // 30 Nov 2026: the alAllowances collection and alUploads.allowances
    'docs/DECISIONS.md':                    42_700,   // 24 Dec 2026: RAISED 42,000 -> 42,700, three decisions moved from KNOWN_LIMITATIONS. 23 Dec 2026: RAISED 41,700 -> 42,000 for the owner's answer on release frequency. 23 Dec 2026: RAISED 40,500 -> 41,700 for the Link Designer page's removal: what stayed, where it went, what waits. 22 Dec 2026: RAISED 39,900 -> 40,500 for the five "Fill from calendar" behaviours the owner kept. 22 Dec 2026: comments stripped at publish, and why that is not the build step. 1 Dec 2026: lowered, the settled history moved to docs/archive/. 17 Dec 2026: the access gate, not a cache wipe, protects the next person on a device. 18 Dec 2026: the roster-data.js split reversed (owner) 19 Dec 2026: three decisions moved in from KNOWN_LIMITATIONS.md (whole-app docs check).
    'docs/FILE_INDEX.md':                   219_000,   // the ONE catalogue: one row per file, so it grows with every new module or suite (history in git log). RAISED 232,200 -> 232,400 for comment-size-ratchet.test.mjs's row (20 Dec 2026)
    'docs/GUIDE_SOURCES.md':                142_000,   // guides check 16 Dec 2026: 14 new sourced register rows, and many re-read rows' findings
    'docs/NEW_LINK_START.md':                11_000,
    'docs/OPERATIONS_RARE.md':               15_000,
    'docs/PHONE_RELEASE_CHECKLIST.md':       19_000,   // 23 Dec 2026: one page from two (12,000 + 10,500)
    'docs/KNOWN_LIMITATIONS.md':             57_000,   // 24 Dec 2026: lowered 69,000 -> 57,000, only what is true today. 23 Dec 2026: lowered, the previous design's section gone. 15 Dec 2026: lowered, the Link Designer's specs fixed (v29.33) and their entry gone. 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/LATENCY.md':                       4_000,   // 23 Dec 2026: November's sign-in figures, from the archive copy deleted that day. 22 Dec 2026: the tap and download findings, both still binding
    'docs/UPLOADS_REFERENCE.md':               32_000,
    'docs/links-26/30-days-off/README.md':     23_000,
    'docs/links-26/README.md':                 30_000,
    'docs/links-26/RULES.md':                  12_000,
    'docs/links-bilingual/README.md':          9_500,   // 23 Dec 2026: takes its RULES.md (4,000 + 6,000)
    'docs/MAINTENANCE_CALENDAR.md':          17_300,   // 23 Dec 2026: RAISED 17,000 -> 17,300, four new dated jobs (Satin Part 3, Pages off, Link Designer's back end, the import's model). 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/OPERATIONS_REFERENCE.md':          39_000,   // 24 Dec 2026: lowered 91,000 -> 39,000, split by how often each part is used (the three below it). 30 Nov 2026: the leave sheet's newer-record, carried-answer and stale-Undo rules. 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/OTHER_DAYS.md':                    11_000,
    'docs/OWNER_GUIDE.md':                    7_000,   // 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/PAYCALC_BACKPAY.md':               16_600,   // 29 Nov 2026: split out of PAYCALC_REFERENCE.md, so the next award has room. 19 Dec 2026: the card's four parts and its one accrual (Release 2 of the evolution plan)
    'docs/PAYCALC_REFERENCE.md':             58_000,   // 29 Nov 2026: lowered, back pay moved to PAYCALC_BACKPAY.md. 19 Dec 2026: one figure per tax year and the lead year (Release 1 of the evolution plan)
    'docs/RECOVERY_RUNBOOK.md':              41_500,   // 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/ROADMAP.md':                       42_000,   // 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/SECURITY_RELEASE_PLAN.md':         32_500,   // 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/VALIDATION_REGISTER.md':           16_000,
};

test('every document is at or under its cap', () => {
    const over = Object.entries(CAPS)
        .filter(([f]) => existsSync(new URL(f, REPO_ROOT_URL)))
        .map(([f, cap]) => [f, size(f), cap])
        .filter(([, n, cap]) => Number(n) > Number(cap))
        .map(([f, n, cap]) => `${f}: ${n} characters against a cap of ${cap}`);
    assert.deepEqual(over, [],
        `these documents have grown past their caps:\n  ${over.join('\n  ')}\n` +
        'Take out what has become history first (git log holds it). If the growth is real content, ' +
        'raise the cap in this commit with a one-line reason — see this file\'s header.');
});

test('and no cap is quietly generous — a shrunk document brings its cap down', () => {
    const slack = Object.entries(CAPS)
        .filter(([f]) => existsSync(new URL(f, REPO_ROOT_URL)))
        .map(([f, cap]) => [f, size(f), cap])
        .filter(([, n, cap]) => tooGenerous(Number(n), Number(cap)))
        .map(([f, n, cap]) => `${f}: ${n} characters under a cap of ${cap} — lower it to ${capFor(Number(n))}`);
    assert.deepEqual(slack, [],
        `these caps have more room than the rule gives:\n  ${slack.join('\n  ')}\n` +
        'Lower each to the figure named, so the saving is kept rather than banked as headroom.');
});

test('every document has a cap, and every cap has a document', () => {
    const docs = documents();
    const uncapped = docs.filter(f => !(f in CAPS));
    const orphaned = Object.keys(CAPS).filter(f => !docs.includes(f));
    assert.deepEqual(uncapped, [],
        `these documents have no cap — add each at ${'`'}its size × 1.05, rounded up to the next 1,000${'`'}:\n  ` +
        uncapped.map(f => `${f} → ${capFor(size(f))}`).join('\n  '));
    assert.deepEqual(orphaned, [], `these caps name a document that is gone — delete them:\n  ${orphaned.join('\n  ')}`);
});

test('the scan finds the documents it is meant to — guard the guard', () => {
    const docs = documents();
    assert.ok(docs.filter(f => f.startsWith('docs/')).length > 20, 'the docs/ scan found almost nothing');
    assert.ok(docs.filter(f => f.startsWith('.claude/rules/')).length > 10, 'the rules scan found almost nothing');
    assert.ok(docs.includes('docs/DECISIONS.md'), 'the scan missed DECISIONS.md');
    assert.ok(docs.includes('docs/links-26/RULES.md'), 'the scan stopped reading docs/ sub-folders');
    assert.ok(!docs.some(f => f.startsWith(ARCHIVE)), 'the archive is settled history and carries no cap');
    assert.ok(readdirSync(new URL(ARCHIVE, REPO_ROOT_URL)).includes('README.md'), 'the archive exclusion names a folder that is gone');
    assert.equal(capFor(10_000), 11_000, 'the cap rule moved without this file\'s header');
    assert.equal(tooGenerous(2_860, 6_000), true, 'a small document that halved must bring its cap down');
    assert.equal(tooGenerous(5_244, 6_000), false, 'a document at the rule\'s own figure is not too generous');
});
