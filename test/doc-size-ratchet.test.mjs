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
    '.claude/rules/admin.md':                11_200,   // ← 24 Dec 2026: who may override the rest and days-in-a-row rules (owner)
    '.claude/rules/calendar.md':             15_000,   // 24 Dec 2026: the rows that restated a module's header now point at it
    '.claude/rules/css-tokens.md':           59_000,   // 7 Dec 2026: the chosen-fill rule narrowed to SOLID navy (a named tint allowed)
    '.claude/rules/guide-pages.md':          61_000,   // guides check 16 Dec 2026: new rules (2× text, forced colours, the back route, Railcard/Rangers/FIP owner's calls)
    '.claude/rules/nav-drawer.md':           12_000,
    '.claude/rules/notifications.md':        22_000,
    '.claude/rules/operations.md':            6_500,   // 26 Dec 2026: 6,400 -> 6,500, a person's row that opens, and the code shown once.
                                                        // 23 Dec 2026: 6,350 -> 6,400, a day can be left as it is. The Booked leave on a new line card's row
    '.claude/rules/paycalc.md':              26_900,   // 27 Dec 2026: raised from 26,000: a second payslip, with its own line names and places, and tax-free pay by the week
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
    'design/satin/PAGES.md': 18_600,   // 27 Dec 2026: raised from 17,900 for the Calendar's own section, "Your Period in Numbers". NEW the same day, what only one page has, split out of the design guide
    'design/satin/SATIN_DESIGN_LANGUAGE.md': 128_700,   // 27 Dec 2026: LOWERED from 129,100: one page's own parts moved to PAGES.md; new are waiting, empty and failed states, movement, lists, tables and bars, the layers, a small change, and a sample form a test runs
    'docs/A11Y_BASELINE.md':                 10_000,   // 24 Dec 2026: lowered, trimmed to what a reader needs today.
    'docs/AL_WORKBOOK.md':                  51_000,   // 24 Dec 2026: lowered, trimmed to what a reader needs today.
    'docs/ARCHITECTURE.md':                  18_000,   // 24 Dec 2026: lowered, the deleted documents' list is docs/archive/README.md's alone.
    'docs/AUTH_AND_SESSIONS.md':            55_000,   // 24 Dec 2026: lowered, trimmed to what a reader needs today.
    'docs/BRASS_PLAN.md':                    14_000,
    'docs/CALENDAR_DATA.md':                 16_600,   // 17 Dec 2026: invariants 3, 4, 11, 16, 17, 20 restated by the Calendar check (access gate on the leave read, no-answer keeps the own copy, months stamped as answered)
    'docs/DATA_MODEL.md':                    53_000,   // 30 Nov 2026: the alAllowances collection and alUploads.allowances
    'docs/DECISION_MAP.md':                  12_500,   // 24 Dec 2026: new (the whole-app audit). A row a decision; a full map loses its least-asked row, not its cap.
    'docs/DECISIONS.md':                    40_200,   // 25 Dec 2026: RAISED 39,500 -> 40,200, the test audit's findings and the owner's answer on reference pictures, moved from ROADMAP.md.
    'docs/FILE_INDEX.md':                   154_200,   // the ONE catalogue, so it grows with every new module or suite. 27 Dec 2026: raised from 154,160 for how the payslip check keeps a match; raised from 154,060 for what the payslip check keeps to ask about; raised from 153,600 for file-drop.js and onNewDay, and for the payslip check's names; raised from 152,800 for "Your Period in Numbers" (two modules, two suites); raised from 152,550 for the commit hook, the type-check gate and the pictures script, each run by a test at last; from 152,000 for the double-tap module and its two suites, then for the Operations audit's exports and settings-pay-data-card.js; raised from 150,000 for the Pay files split up. 24 Dec 2026: lowered from 219,000, every row cut to what the file is and its one trap.
    'docs/GUIDE_SOURCES.md':                146_500,   // 25 Dec 2026: RAISED 142,000 -> 146,500: seven sourced FIP rows, a second Conflict, and a fact check's findings
    'docs/NEW_LINK_START.md':                9_000,   // 24 Dec 2026: trimmed to what a reader needs today, in the layout of the same day's split.
    'docs/OPERATIONS_RARE.md':               11_500,   // 24 Dec 2026: trimmed to what a reader needs today, in the layout of the same day's split.
    'docs/PHONE_RELEASE_CHECKLIST.md':       19_000,   // 23 Dec 2026: one page from two (12,000 + 10,500)
    'docs/KNOWN_LIMITATIONS.md':             52_000,   // 24 Dec 2026: trimmed to what a reader needs today, in the layout of the same day's split.
    'docs/LATENCY.md':                       4_000,   // 23 Dec 2026: November's sign-in figures, from the archive copy deleted that day. 22 Dec 2026: the tap and download findings, both still binding
    'docs/UPLOADS_REFERENCE.md':               22_000,   // 24 Dec 2026: trimmed to what a reader needs today, in the layout of the same day's split.
    'docs/links-26/30-days-off/README.md':     23_000,
    'docs/links-26/README.md':                 30_000,
    'docs/links-26/RULES.md':                  12_000,
    'docs/links-bilingual/README.md':          9_500,   // 23 Dec 2026: takes its RULES.md (4,000 + 6,000)
    'docs/MAINTENANCE_CALENDAR.md':          17_300,   // 23 Dec 2026: RAISED 17,000 -> 17,300, four new dated jobs (Satin Part 3, Pages off, Link Designer's back end, the import's model). 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/OPERATIONS_REFERENCE.md':          28_000,   // 26 Dec 2026: 27,500 -> 28,000, giving a one-time code, beside the older reset until that goes.
                                                        // 24 Dec 2026: trimmed to what a reader needs today, in the layout of the same day's split.
    'docs/OTHER_DAYS.md':                    11_000,
    'docs/OWNER_GUIDE.md':                    7_000,   // 19 Dec 2026: lowered, the whole-app docs check deduplicated it.
    'docs/PAYCALC_BACKPAY.md':               16_600,   // 29 Nov 2026: split out of PAYCALC_REFERENCE.md, so the next award has room. 19 Dec 2026: the card's four parts and its one accrual (Release 2 of the evolution plan)
    'docs/PAYCALC_REFERENCE.md':            54_170,   // 27 Dec 2026: raised from 54,000: the payslip check's five fixes (what is asked first and when, what a match does not say, what is kept). 24 Dec 2026: lowered, trimmed to what a reader needs today.
    'docs/RECOVERY_RUNBOOK.md':              37_000,   // 24 Dec 2026: lowered, trimmed to what a reader needs today.
    'docs/ROADMAP.md':                       35_700,   // 26 Dec 2026: raised from 35,000 for the payslip check's further phases (owner asked). Before it, the same day: raised from 34,000 for five entries the owner asked for or is owed (passwords to the payslip decoder), history folded first.
    'docs/SECURITY_RELEASE_PLAN.md':         27_000,   // 24 Dec 2026: lowered, trimmed to what a reader needs today.
    'docs/VALIDATION_REGISTER.md':           12_600,   // 27 Dec 2026: raised from 12,000 for VAL-PAY-014, leave on a rostered Saturday (the owner's question).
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
