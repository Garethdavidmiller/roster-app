// @ts-check
// @lane hygiene
/**
 * payroll-anonymity.test.mjs — NO ROSTER NAME SITS BESIDE A PAYROLL FACT IN THE TRACKED TREE.
 *
 * ── WHY THIS IS A TEST AND NOT A TIDY-UP (v23.96) ───────────────────────────────────────────────
 *
 * It has been cleaned once already. v23.71 removed the thirteen real payslips from the repository
 * because `firebase.json`'s `test-fixtures/**` exclusion governs Firebase Hosting and cannot speak
 * for the GitHub Pages mirror, which publishes the repository root with no ignore list. What that
 * pass moved was the FIGURES. What it left behind was the commentary that attributed them — and an
 * external review found it still there four releases later, naming four colleagues against payslip
 * numbers, a student-loan plan, a pro-rata factor and a pay baseline.
 *
 * Measured at the time, on the staff-facing origin:
 *
 *     garethdavidmiller.github.io/roster-app/paycalc-calc.test.mjs      200
 *     garethdavidmiller.github.io/roster-app/e2e/paycalc.spec.js   200
 *     myb-roster.web.app/paycalc-calc.test.mjs                          404
 *
 * So this is not a repository-hygiene preference. A colleague's name beside their payroll figure
 * was fetchable from the app's own URL, by the origin most staff use.
 *
 * ── WHAT IT IS NOT ──────────────────────────────────────────────────────────────────────────────
 *
 * It is NOT "no roster names in tests". Names are legitimate fixtures: the roster-suggestion suite
 * looks members up BY NAME because it needs their real base patterns, and `roster-data.js` is a
 * deliberate public classification (owner, 4 Sep 2026 — shift patterns are on the station's own
 * printed rosters). Blanket-replacing those would break real tests and protect nothing.
 *
 * The line this draws is a name CO-LOCATED WITH A PAYROLL TERM. A rota pattern is public; what
 * somebody was paid, what they were deducted, and which student-loan plan they are on is not.
 *
 * ── HOW TO SATISFY IT ───────────────────────────────────────────────────────────────────────────
 *
 * Keep the arithmetic; drop the attribution. "the reference payslip", "a 20 April joiner", "the
 * developer account" all carry the provenance a reader needs — that a figure came from a real
 * payslip rather than an invented one — without naming whose it was. There is no testing value in
 * the name, which is the whole reason this is cheap to obey.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { teamMembers } from '../roster-data.js';

/** Payroll vocabulary. Deliberately broad — a false positive costs one reworded comment. */
const PAYROLL = /student\s*loan|\bplan\s*[1245]\b|postgrad|taxable pay|tax paid|payslip|pension|\bYTD\b|year to date|net pay|take[- ]home|national insurance|£\s?\d/i;

/**
 * LEAVE vocabulary — a person's leave BALANCE, not the subject of annual leave (v24.15).
 *
 * Added after an external review found `docs/AL_WORKBOOK.md` publishing roughly fifty dated entries
 * naming colleagues against their days taken, days remaining and — in one line — a reason for
 * absence. `docs/` is inside the Pages mirror, and that file answered HTTP 200 while returning 404
 * on Firebase, which is the same asymmetry this suite already exists for.
 *
 * Deliberately NARROWER than `PAYROLL`. The words "annual leave" are everywhere in this app and
 * mean nothing on their own; what identifies a person is a COUNT against them — a balance, a
 * remainder, an over-quota day — or a reason for absence, which this app never records anywhere
 * (CLAUDE.md states that as a GDPR rule, and a served document is the last place to break it).
 */
const LEAVE = /over[- ]quota|days remaining|grid days|days taken|\blong[- ]term sick|\bsickness\b|reason for absence/i;

/**
 * A LEAVE FIGURE — an allowance, a joining year's figure, a day in lieu, a count of AL days — as a
 * TERM beside a NUMBER (16 Nov 2026).
 *
 * Added after a sweep of the test files found what `LEAVE` could not see, because none of it used a
 * balance word: `getALEntitlement(<a real member>, 2026), 18` asserting a joining-year figure the
 * clerks transcribed for that person; a test title naming a member beside "gets 32, not 34"; a
 * comment naming another beside the figure a pro-rating bug once credited them; and a fixture that
 * looked a member up by name two lines above "31 recorded days against a 32-day entitlement". The
 * test files are served by the Pages mirror exactly as docs are, so each was a colleague's leave on a
 * public URL. Tests now use invented people, or pick a real row by its SHAPE (role, line, start date)
 * and never write the name down.
 *
 * The term alone is not enough — "the allowance" is the app's vocabulary — so it takes a NUMBER of
 * one or two digits on the line too, once dates are taken out (a year, an ISO date, `new Date(…)`,
 * "5 Dec", "Dec 5", a section mark): a leave figure is 0–35, and a date is not one.
 *
 * PLAIN ENGLISH TOO (20 Dec 2026). The terms above are the code's and the clerks' words, and a hygiene
 * audit found the two sentences a person would actually write passing straight through: "<name> has 12
 * days of annual leave left" and "<name> booked 9 days of holiday", where "AL … days" was caught. So
 * "annual leave", "holiday(s)" and "days left / booked / off / owed / remaining" are terms as well. A
 * BANK or PUBLIC holiday is a date on the calendar, not anybody's leave, and is not one — the roster
 * tests name a member beside "bank holidays are rest days", which is a pattern, never a balance.
 */
const LEAVE_TERM = /\b(getALEntitlement|entitlementFor|proRatedAL|lieuDays|dispatcherBaseAL|dispatcherLieuDays|boxingDayLieuDays|alPosition|projectAnnualLeaveOverage)\b|\b(entitlement|allowance|lieu)\b|\bAL\b.{0,40}\bdays?\b|\bannual leave\b|(?<!(?:bank|public)[ -])\bholidays?\b|\bdays?\s+(?:left|booked|off|owed|remaining)\b/i;
const MONTH = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
const DATES = [
    /§\s*\d+/g, /\d{4}-\d{2}-\d{2}/g, /new Date\([^)]*\)/g, /\b(19|20)\d\d\b/g,
    new RegExp(`\\b\\d{1,2}(st|nd|rd|th)? ${MONTH}\\b|\\b${MONTH} \\d{1,2}\\b`, 'gi'),
];
/** One or two digits standing alone — not inside an identifier, a decimal, a range or a longer number. */
const SMALL_NUMBER = /(^|[^\d\w.-])\d{1,2}(?![\d\w-])/;

/**
 * Does this line state a leave figure? Exported to the tests below by name, so the rule is proved on
 * lines written for the purpose as well as run over the tree.
 * @param {string} line
 */
function statesLeaveFigure(line) {
    if (!LEAVE_TERM.test(line)) return false;
    const undated = DATES.reduce((l, re) => l.replace(re, ' '), line);
    return SMALL_NUMBER.test(undated);
}

/**
 * How far a name may sit from a leave figure and still be beside it. A test looks somebody up and
 * asserts their figure a line or two later (`const m = byName(…)` … `getALEntitlement(m, 2026), 24`),
 * and a comment introduces a person on one line and their figure on the next. Three lines catches both
 * without reaching the next test.
 */
const NEARBY = 3;

/**
 * The OWNER's own name is the e2e suites' seeded session, so it sits a few lines above whatever that
 * fixture asserts — leave it brought in by the test itself, not a record of anybody's (owner, 16 Nov
 * 2026: "leave seeding alone, but not beside figures"). It is exempt from the NEARBY rule only: on the
 * SAME line as a leave figure it is caught like every other name.
 */
const SEEDED_OWNER = 'G. Miller';

/**
 * The member table itself. It IS the public classification (AUTH_AND_SESSIONS.md → "Public by decision"): a joining year's
 * `proRatedAL` sits on its member's row by design, and the header comment of a row explains that row.
 * Everything else that restates it is a copy, and a copy is what this rule is for.
 */
const LEAVE_FIGURE_EXEMPT = new Set(['roster-member-data.js']);

/**
 * Every leave-figure offence in one file's text. Names are a parameter so the rule can be proved on
 * invented ones.
 * @param {string} text @param {(line: string) => string[]} names
 * @returns {{ line: number, named: string[], text: string, nearby: boolean }[]}
 */
function leaveFigureOffences(text, names) {
    const lines = text.split('\n');
    /** @type {{ line: number, named: string[], text: string, nearby: boolean }[]} */
    const out = [];
    lines.forEach((l, i) => {
        if (!statesLeaveFigure(l)) return;
        const here = names(l);
        if (here.length) { out.push({ line: i + 1, named: here, text: l, nearby: false }); return; }
        const around = lines.slice(Math.max(0, i - NEARBY), i + NEARBY + 1).join('\n');
        const near = names(around).filter(n => n !== SEEDED_OWNER);
        if (near.length) out.push({ line: i + 1, named: near, text: l, nearby: true });
    });
    return out;
}

/**
 * THE SHAPE A COMMENT TAKES (full check, 17 Nov 2026). A comment that explains a bug by the person it
 * happened to put the NAME and the FIGURES on one line and the leave words on the lines around it —
 * "<name>'s chips summed to 33 against a banner reading 32 of 32", with "AL banner" and
 * `consumesEntitlement` a line away — and `statesLeaveFigure`, which wants a leave term and a number on
 * the SAME line, never saw it: it was served from both origins for two months. So a TALLY ("32 of 32",
 * "summed to 33", "totalled 12") on a line that names somebody is an offence when leave words sit
 * within NEARBY lines. `LEAVE_CONTEXT` has no `\b` on the long words on purpose: a leave word inside a
 * code name (`consumesEntitlement`) is still a leave word. The seeded owner is not exempt here — a
 * tally on the SAME line as a name is a statement about that person, whoever they are.
 */
const TALLY = /\b\d{1,3} of \d{1,3}\b|\bsumm(?:ed|ing) to \d{1,3}\b|\btotall?(?:ed|ing) \d{1,3}\b/i;
const LEAVE_CONTEXT = /entitlement|allowance|lieu|annual leave|\bAL\b/i;

/**
 * Every named-tally offence in one file's text. Names are a parameter, as for `leaveFigureOffences`.
 * @param {string} text @param {(line: string) => string[]} names
 * @returns {{ line: number, named: string[], text: string }[]}
 */
function nameTallyOffences(text, names) {
    const lines = text.split('\n');
    /** @type {{ line: number, named: string[], text: string }[]} */
    const out = [];
    lines.forEach((l, i) => {
        if (!TALLY.test(DATES.reduce((x, re) => x.replace(re, ' '), l))) return;
        const here = names(l);
        if (!here.length) return;
        const around = lines.slice(Math.max(0, i - NEARBY), i + NEARBY + 1).join('\n');
        if (LEAVE_CONTEXT.test(around)) out.push({ line: i + 1, named: here, text: l });
    });
    return out;
}

/** Every name the roster publishes, INCLUDING hidden rows — a leaver is still a person. */
const NAMES = teamMembers.map(m => m.name).filter(Boolean);

/** Escape a string for use inside a RegExp. */
const reEscape = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The depot workbook's own name form, `Surname . I` (and `Surname, I`), derived from each app name
 * `I. Surname` — plus the workbook's hyphen shortening (`X-Surname . I` for `I. Xxx-Surname`).
 *
 * Without these the guard read only the app's spelling, and `docs/AL_WORKBOOK.md` quoted the
 * workbook's: it carried a named row's reason for absence beside a leave balance for a release after
 * this suite gained its LEAVE rule, and passed, because `I. Surname` never appeared on that line.
 *
 * @type {{ name: string, re: RegExp }[]}
 */
const WORKBOOK_FORMS = NAMES.flatMap(name => {
    const m = /^([A-Z])\.\s*(.+)$/.exec(name);
    if (!m) return [];
    const [, , surname] = m;
    const surnames = [surname];
    if (surname.includes('-')) {
        const parts = surname.split('-');
        surnames.push(`${parts[0][0]}-${parts.slice(1).join('-')}`);   // Francisco-Charles → F-Charles
    }
    return surnames.map(s => ({
        name,
        // ANY initial, not only the app's: the workbook disagrees on three people (a known-as name,
        // or an error), and one of those three is the row that carried the reason for absence.
        re: new RegExp(`\\b${reEscape(s)}\\s*[.,]\\s*[A-Z]\\b`),
    }));
});

/**
 * Every roster name found on a line, in either spelling. Reported by its APP form, once.
 * @param {string} line
 * @returns {string[]}
 */
function namesOn(line) {
    const found = new Set(NAMES.filter(n => line.includes(n)));
    for (const { name, re } of WORKBOOK_FORMS) if (re.test(line)) found.add(name);
    return [...found];
}

/**
 * Every line of `text` that carries `term` AND names somebody — the same-line rule the LEAVE and PAYROLL
 * scans share. Names are a parameter, as for `leaveFigureOffences`, so the rule is proved on lines built
 * for the purpose as well as run over the tree.
 * @param {string} text @param {RegExp} term @param {(line: string) => string[]} names
 * @returns {{ line: number, named: string[], text: string }[]}
 */
function sameLineOffences(text, term, names) {
    /** @type {{ line: number, named: string[], text: string }[]} */
    const out = [];
    text.split('\n').forEach((line, i) => {
        if (!term.test(line)) return;
        const named = names(line);
        if (named.length) out.push({ line: i + 1, named, text: line });
    });
    return out;
}

/** Binary shapes nothing can leak a name through, and the one directory scanned on purpose. */
const SKIP_EXT = /\.(png|pdf|woff2|ico|jpg|jpeg|webp|zip)$/i;
/** `docs/links-26/**` is excluded on purpose (and `docs/links-24/**` was, until that folder was removed on 7 Nov 2026):
 *  the December 2026 link proposals carry rota names throughout and no pay at all, so scanning them yields a long list
 *  of matches on the word "pension" in a fatigue-rule paragraph and nothing else. */
const SKIP_DIR = /^docs\/links-26\//;

/**
 * Directories a WALK must not descend into. `git ls-files` excludes these for free; a filesystem
 * walk has to be told. They are either not tracked (node_modules, run artefacts) or not files
 * (.git itself), so skipping them cannot hide a tracked leak.
 */
const UNTRACKED_DIRS = new Set([
    '.git', 'node_modules', 'test-results', 'playwright-report', 'coverage', '.firebase',
]);

/**
 * ── WHY THIS IS NOT JUST `git ls-files` (v24.13) ────────────────────────────────────────────────
 *
 * It was, and that broke an explicit repository promise. `npm test` is supposed to run on a bare
 * checkout — README states it, `test:nodeps` gates it in CI, and an external reviewer verifies each
 * release by unzipping the GitHub archive and running the estate. A ZIP has no `.git`, so this
 * suite died with `fatal: not a git repository` and took the whole hygiene lane red with it —
 * 3,263 of 3,264 passing, the one failure being the guard itself rather than anything it guards.
 *
 * CI never saw it, because CI clones. That is the same shape as the defect this release already
 * fixed in the roster importer: a path nobody executes cannot fail, and the environment that would
 * have shown it is the one nobody runs.
 *
 * `git ls-files` stays the PREFERRED answer, because "tracked" is exactly the question — the Pages
 * mirror publishes the tracked tree and nothing else. The walk is the fallback, and it is
 * deliberately WIDER than git: it may scan an untracked stray, which costs a reworded line, where
 * missing a tracked file would cost the thing this guard exists to prevent. The superset property
 * is asserted below rather than assumed.
 *
 * @param {{ allowGit?: boolean }} [opts] — `allowGit: false` forces the archive path, for the test
 *        that proves the fallback works without having to delete a `.git` directory to find out.
 * @returns {string[]} repo-relative paths, scannable text files only
 */
function listFiles({ allowGit = true } = {}) {
    const keep = (/** @type {string} */ f) => !SKIP_EXT.test(f) && !SKIP_DIR.test(f);
    if (allowGit) {
        try {
            return execFileSync('git', ['ls-files'], {
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'ignore'],   // a missing .git must not print to the run
            }).split('\n').filter(Boolean).filter(keep);
        } catch {
            // No git metadata (an unzipped archive) or no git binary. Fall through to the walk.
        }
    }
    /** @type {string[]} */
    const out = [];
    (function walk(/** @type {string} */ dir) {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const rel = dir === '.' ? entry.name : `${dir}/${entry.name}`;
            if (entry.isDirectory()) {
                if (UNTRACKED_DIRS.has(entry.name)) continue;
                walk(rel);
            } else if (entry.isFile()) {
                out.push(rel);
            }
        }
    })('.');
    return out.filter(keep).sort();
}

const TRACKED = listFiles();

// ── THE ARCHIVE FALLBACK (v24.13) ──────────────────────────────────────────────────────────────
//
// These run in a CLONE, where git is available, so they cannot prove "the ZIP works" by being here.
// What they prove is the property that makes the ZIP work: the walk sees everything git sees. A
// test that merely called the fallback and checked it returned SOMETHING would pass on a walk that
// had quietly stopped descending — which is the failure mode worth catching, because a file this
// guard does not scan is a file it cannot protect.
describe('the enumeration survives an unzipped archive, with nothing lost', () => {
    test('the fallback is a SUPERSET of what git tracks — no scanned file is dropped', () => {
        const viaGit  = listFiles();                      // the preferred answer, in a clone
        const viaWalk = new Set(listFiles({ allowGit: false }));
        assert.ok(viaGit.length > 100, `git listed only ${viaGit.length} files — this proves nothing`);
        const missed = viaGit.filter(f => !viaWalk.has(f));
        assert.deepEqual(missed, [],
            'the archive fallback does not reach these tracked files, so in a ZIP they would go '
            + 'unscanned and a name beside a payroll figure in one of them would ship unnoticed:\n  '
            + missed.slice(0, 20).join('\n  '));
    });

    test('every file class this guard must read is actually in the list', () => {
        // THE SUPERSET TEST ABOVE CANNOT SEE A BUG IN `keep`, and a mutation proved it: narrowing
        // `keep` to drop every `.md` left that assertion green, because the git list and the walk
        // are filtered by the SAME predicate and so lose the same files together. Two copies
        // agreeing because they share the broken part is the defect shape this repo keeps meeting.
        //
        // Docs are not an incidental class here — they are where the external review found real
        // names beside payroll figures. So the classes are asserted against the FINAL list.
        const have = new Set(TRACKED.map(f => f.replace(/^.*\./, '')));
        for (const ext of ['js', 'mjs', 'md', 'html', 'css', 'json']) {
            assert.ok(have.has(ext),
                `no .${ext} file survived the filter, so this guard scans none of them — `
                + 'a name beside a payroll figure in one would ship unseen');
        }
    });

    test('and it refuses the directories git excludes for free', () => {
        // A walk that descended into node_modules would scan tens of thousands of third-party files,
        // turn a fast guard into a slow one, and report offences in code this repo does not own.
        const viaWalk = listFiles({ allowGit: false });
        const strays  = viaWalk.filter(f => /(^|\/)(\.git|node_modules|test-results|playwright-report)\//.test(f));
        assert.deepEqual(strays, [], `the walk descended where it should not:\n  ${strays.slice(0, 5).join('\n  ')}`);
    });

    test('the scan itself runs on the fallback list, not merely the git one', () => {
        // Guard the guard: the walk must produce a list the real scan can consume — same shape,
        // same relative paths, readable. A fallback that returned absolute paths, or `./`-prefixed
        // ones, would read zero files and report a clean tree.
        const viaWalk = listFiles({ allowGit: false });
        assert.ok(viaWalk.includes('test/payroll-anonymity.test.mjs'), 'the walk did not find this file');
        assert.ok(viaWalk.every(f => !f.startsWith('/') && !f.startsWith('./')),
            'the walk returned paths readFileSync cannot resolve from the repo root');
    });
});

describe('no roster name sits beside a LEAVE FIGURE — an allowance, a joining year, a day in lieu', () => {
    /** Names on a line, for a fixture: an invented roster. */
    const fake = (/** @type {string[]} */ roster) => (/** @type {string} */ l) => roster.filter(n => l.includes(n));
    const Q = fake(['Q. Example', SEEDED_OWNER]);

    test('the rule sees each shape the November sweep found', () => {
        // Every line here is the SHAPE of a real offence, with an invented name in it.
        for (const line of [
            "assert.equal(getALEntitlement(byName('Q. Example'), 2026), 18, 'the clerks\\' figure');",
            "test('getALEntitlement: a CEA on a FIXED roster (Q. Example) gets 32, not 34', () => {",
            '// Q. Example has proRatedAL: { 2026: 24 }; standard CEA entitlement is 32.',
            "// one Dispatcher's joining year skipped the lieu count — Q. Example was credited a flat 12",
            "assert.equal(r.headline, 'Q. Example will be 1 day over their 2026 annual leave allowance');",
            "assert.equal(text, '✓ Deleted 2 AL days for Q. Example');",
            // The plain-English balance, which the code's vocabulary alone let through (20 Dec 2026).
            'Q. Example has 12 days of annual leave left this year.',
            'Q. Example booked 9 days of holiday in March.',
            'Q. Example has 4 days left to book before the year ends.',
        ]) {
            assert.equal(leaveFigureOffences(line, Q).length, 1, `not caught: ${line}`);
        }
        // …and a figure asserted a couple of lines below the lookup that names the person.
        const nearby = "const m = byName('Q. Example');\nassert.ok(m);\nassert.equal(getALEntitlement(m, 2027), 32);";
        assert.deepEqual(leaveFigureOffences(nearby, Q).map(o => [o.line, o.nearby]), [[3, true]]);
    });

    test('and it lets through what is not a figure, or not beside a name', () => {
        for (const line of [
            // A date is not a leave figure, in any of the forms the tree writes one.
            "// Q. Example's allowance is provisional until the 14 Nov 2026 copy of the workbook (§5).",
            "{ memberName: 'Q. Example', date: '2026-12-05', type: 'annual_leave', value: 'AL' }",
            "assert.equal(allowanceForBoxingDay(2026), 2027, 'Q. Example');",
            // A figure with no name, and a name with no leave term.
            'assert.equal(getALEntitlement({ role: \'CEA\', rosterType: \'main\' }), 32);',
            "assert.equal(roleOn(byName('Q. Example'), new Date(2026, 10, 22)), 'CEA');",
            // A bank holiday is a date, not anybody's leave — the roster tests name a member beside one.
            "test('Q. Example: pattern 4 from week 2 — whose bank holidays are rest days', () => {",
        ]) {
            assert.deepEqual(leaveFigureOffences(line, Q), [], `a false positive: ${line}`);
        }
        // The seeded owner a few lines above a fixture's figure is the fixture, not a record…
        const seeded = `await seedSession(page, '${SEEDED_OWNER}');\nawait page.goto('/');\nawait expect(taken).toHaveText('1 AL day');`;
        assert.deepEqual(leaveFigureOffences(seeded, Q), []);
        // …but on the SAME line as one it is caught like any other name.
        assert.equal(leaveFigureOffences(`'✓ Deleted 1 AL day for ${SEEDED_OWNER}'`, Q).length, 1);
    });

    test('a name on a line that states a TALLY, with leave words on the lines around it', () => {
        // The shape that was served for two months, with an invented name.
        const comment = [
            '// AL override — was listed and counted, while `consumesEntitlement` (which the AL banner',
            '// above it uses) correctly ignored it. One card, two disagreeing counts of the same thing:',
            "// Q. Example's chips summed to 33 against a banner reading 32 of 32, and their December period",
            '// began a day before their leave did.',
        ].join('\n');
        assert.equal(leaveFigureOffences(comment, Q).length, 0, 'premise: the same-line rule cannot see it');
        assert.deepEqual(nameTallyOffences(comment, Q).map(o => o.line), [3]);
        // A tally beside a name with no leave words near is not about leave…
        assert.deepEqual(nameTallyOffences("// Q. Example's grid: 3 of 7 shifts were earlies", Q), []);
        // …and the same paragraph with the name taken out is no offence at all.
        assert.deepEqual(nameTallyOffences(comment.replace("Q. Example's", "one member's"), Q), []);
        // A date is not a tally.
        assert.deepEqual(nameTallyOffences('// Q. Example — AL booked from 1 of Jan', Q).length, 0);
    });

    test('every tracked text file', () => {
        /** @type {string[]} */
        const offences = [];
        for (const file of TRACKED) {
            if (LEAVE_FIGURE_EXEMPT.has(file)) continue;
            let text;
            try { text = readFileSync(file, 'utf8'); } catch { continue; }
            for (const o of leaveFigureOffences(text, namesOn)) {
                offences.push(`${file}:${o.line}  [${o.named.join(', ')}]${o.nearby ? ' (nearby)' : ''}  ${o.text.trim().slice(0, 120)}`);
            }
            for (const o of nameTallyOffences(text, namesOn)) {
                offences.push(`${file}:${o.line}  [${o.named.join(', ')}] (tally)  ${o.text.trim().slice(0, 120)}`);
            }
        }
        assert.deepEqual(offences, [],
            'A roster name is beside a LEAVE FIGURE — an allowance, a joining year\'s figure, a day in lieu or '
            + `a count of AL days — in a file the GitHub Pages mirror serves at HTTP 200:\n\n  ${offences.join('\n  ')}\n\n`
            + 'A test checks a RULE with an invented member of the same shape. A test of the REAL roster '
            + 'selects its rows by a property (role, line, start date) and loops; a failure message may name '
            + 'the person only if it prints no figure. A comment says "a member" or "one Dispatcher". The '
            + 'figures themselves live in roster-member-data.js, which is the classification, and nowhere else.');
    });
});

// ── THE TREE SCANS CAN SEE A NAME, AND A TERM BESIDE IT (test audit, 22 Dec 2026) ──────────────────
// The leave-figure rule above is proved on invented names. The three scans of the tree were not proved at
// all on the names they really look for: with `NAMES` empty — the roster's export reshaped, a `name` field
// renamed — `namesOn` answered [] for every line, and the leave-figure, leave-balance and payroll scans all
// reported a clean tree (measured: `const NAMES = [];` left this file 10 of 10 green). A guard that reads
// nobody's name protects nobody, and says so nowhere. So the premise is asserted, with the REAL detector,
// on lines BUILT here at run time: no name is written in this file, so the scan cannot trip over its own proof.
describe('the tree scans can see a roster name, in either spelling, beside each rule\'s term', () => {
    /** A roster row whose name is the plain `I. Surname` shape, chosen by that shape and never written down. */
    const plain = /** @type {string} */ (NAMES.find(n => n !== SEEDED_OWNER && /^[A-Z]\. [A-Z][a-z]+$/.test(n)));
    const workbook = () => `${plain.slice(3)} . ${plain[0]}`;   // the depot workbook's `Surname . I`

    test('the roster gave the names, and `namesOn` finds one as the app and as the workbook spell it', () => {
        assert.ok(NAMES.length > 20, `the roster gave only ${NAMES.length} names — the scans below would read nobody's`);
        assert.ok(plain, 'premise: a plain `I. Surname` row to prove the rule with');
        assert.ok(namesOn(`// a comment about ${plain} and a pattern`).includes(plain), 'the app spelling is not seen');
        assert.ok(namesOn(`| ${workbook()} | row 14 |`).includes(plain), 'the workbook spelling is not seen');
        assert.deepEqual(namesOn('// a comment about a member and a pattern'), [], 'a line naming nobody names nobody');
    });

    test('a name beside a payroll term, and beside a leave balance, is an offence; either alone is not', () => {
        for (const [term, words] of /** @type {[RegExp, string][]} */ ([
            [PAYROLL, 'is on Student Loan Plan 2'], [PAYROLL, 'take-home was short'], [PAYROLL, 'paid £151.86'],
            [LEAVE, 'has 4 days remaining'], [LEAVE, 'two over-quota days'],
        ])) {
            const found = sameLineOffences(`// first line\n// ${plain} ${words}`, term, namesOn);
            assert.deepEqual(found.map(o => [o.line, o.named.includes(plain)]), [[2, true]], `not caught: a name beside "${words}"`);
            assert.equal(sameLineOffences(`// ${workbook()} ${words}`, term, namesOn).length, 1, `not caught in the workbook's spelling: "${words}"`);
            assert.deepEqual(sameLineOffences(`// a member ${words}`, term, namesOn), [], `a false positive: "${words}" with no name`);
        }
        assert.deepEqual(sameLineOffences(`// ${plain} works the early line`, PAYROLL, namesOn), [], 'a name beside a pattern is public');
        assert.deepEqual(sameLineOffences(`// ${plain} works the early line`, LEAVE, namesOn), []);
    });

    test('a leave figure a few lines from a real name is seen by the scan the tree runs', () => {
        const nearby = `const m = byName('${plain}');\nassert.ok(m);\nassert.equal(getALEntitlement(m, 2027), 32);`;
        assert.deepEqual(leaveFigureOffences(nearby, namesOn).map(o => [o.line, o.nearby]), [[3, true]]);
    });
});

describe('no roster name sits beside a LEAVE BALANCE in the tracked tree', () => {
    test('every tracked text file', () => {
        /** @type {string[]} */
        const offences = [];
        for (const file of TRACKED) {
            let text;
            try { text = readFileSync(file, 'utf8'); } catch { continue; }
            for (const o of sameLineOffences(text, LEAVE, namesOn)) {
                offences.push(`${file}:${o.line}  [${o.named.join(', ')}]  ${o.text.trim().slice(0, 120)}`);
            }
        }
        assert.deepEqual(offences, [],
            'A roster name is on the same line as a leave balance or a reason for absence, in a file '
            + `the GitHub Pages mirror serves at HTTP 200:\n\n  ${offences.join('\n  ')}\n\n`
            + 'Same remedy as the payroll rule above: keep the arithmetic, drop the attribution — '
            + '"a member", "one Dispatcher", "the joining year". A METHOD needs no name. If the '
            + 'per-person record itself is the point, it does not belong in the tree at all: '
            + 'docs/AL_WORKBOOK.local.md is gitignored for exactly that, and docs/AL_WORKBOOK.md '
            + 'section 12 says why.');
    });
});

describe('no roster name sits beside a payroll fact in the tracked tree', () => {
    test('every tracked text file', () => {
        /** @type {string[]} */
        const offences = [];
        for (const file of TRACKED) {
            let text;
            try { text = readFileSync(file, 'utf8'); } catch { continue; }
            for (const o of sameLineOffences(text, PAYROLL, namesOn)) {
                offences.push(`${file}:${o.line}  [${o.named.join(', ')}]  ${o.text.trim().slice(0, 120)}`);
            }
        }
        assert.deepEqual(offences, [],
            'A roster name is on the same line as a payroll term, in a file the GitHub Pages mirror '
            + `serves at HTTP 200:\n\n  ${offences.join('\n  ')}\n\n`
            + 'Keep the assertion, drop the attribution — "the reference payslip", "a 20 April '
            + 'joiner", "the developer account". The provenance survives; the name is not needed to '
            + 'make the arithmetic true. If this really is a false positive (a name beside the WORD '
            + '"pension" with no personal figure attached), reword the line rather than widening '
            + 'the rule: this guard exists because the same cleanup was done once and grew back.');
    });
});
