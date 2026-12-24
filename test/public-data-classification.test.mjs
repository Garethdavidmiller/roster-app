// @lane hygiene
/**
 * public-data-classification.test.mjs — what may be shipped in a WORLD-READABLE file.
 * Run: node scripts/run-tests.mjs test/public-data-classification.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * `roster-data.js` is served to anyone who asks. Measured 4 Sep 2026 against the live site with no
 * session, no PIN and no token: 53 named staff with their roster type and cycle position, five start
 * dates and nine leave entitlements, plus `roster-cycle-data.js` carrying the patterns those numbers
 * index into. Together they let a stranger compute any named member's shift for any date.
 *
 * **That is a deliberate classification, not a leak** (owner, 4 Sep 2026): shift patterns are on the
 * station's own printed rosters and staff share them freely, so the base roster is not confidential.
 * The reasoning and the measurement live in `AUTH_AND_SESSIONS.md` → "Public by decision", which is the authority; this file is
 * the part a document cannot do.
 *
 * ── WHAT IT ACTUALLY GUARDS ─────────────────────────────────────────────────────────────────────
 *
 * Not the decision — the BLAST RADIUS of the decision. A classification is made once, about the
 * fields that existed on the day it was made, and then the file goes on accepting new ones. The
 * failure is not somebody publishing a phone number on purpose; it is somebody adding `mobile` or
 * `homeStation` or `payGrade` to a member record for a good reason, never learning that the file is
 * world-readable, and shipping it in the same commit. Nothing would fail. Nothing would say a word.
 * An external reviewer found the gap in the DOCUMENT this time — the next field would not be in a
 * document at all.
 *
 * So the allowlist below is the thing with teeth: a field nobody has classified fails here, and the
 * only way past is to decide, in the open, that the new field may be public too.
 *
 * **A classified field's VALUE is held to its vocabulary** (test audit, 22 Dec 2026). Until then only
 * field names were read: an invented date of birth put into `role`, a phone number after a `name` and
 * a text in place of `startDate` each passed. Every field now has a rule for what it may hold — a
 * grade, a pattern name, a small number, a flag, a date — so the one free text left is a surname,
 * and that is letters, hyphens and apostrophes only. **What is still not checked**: which letters a
 * surname spells, and which day a date names.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as rosterData from '../roster-data.js';
import * as rosterMemberData from '../roster-member-data.js';
import * as rosterCycleData from '../roster-cycle-data.js';

const { teamMembers, CONFIG } = rosterData;

/**
 * Every field a `teamMembers` entry may carry, each classified as safe to publish.
 *
 * ADDING A FIELD IS A DECISION, NOT A FORMALITY. Ask what a stranger learns from it, then add it
 * here with the answer. If the answer is "something they should not know", it does not belong in
 * this file at all — it belongs in Firestore behind a claim, like `staffContact` (the work email,
 * which is readable only by its owner and the admin, and is deliberately NOT here).
 */
const PUBLIC_MEMBER_FIELDS = /** @type {const} */ ({
    name:          'The display name, in the form staff already use on a printed roster.',
    role:          'CEA / CES / Dispatcher / Management / Other Staff — the grade, which the roster prints.',
    rosterType:    'Which shift pattern they follow. The patterns themselves are public too.',
    currentWeek:   'Where in that pattern they sit. Meaningless without the pattern, and both are public.',
    hidden:        'A display flag — leavers and management rows the picker does not offer.',
    managerOnly:   'A display flag — a login-capable account with no roster of its own.',
    otherStaff:    'A display flag — a login-capable account with no roster and no manager rights '
        + '(owner, 23 Nov 2026). Says only that the name signs in; why they do is never written here.',
    startDate:     'When their roster begins. On the printed roster as the week they first appear.',
    noProRate:     'A pay flag for a secondment return. Carries no figure.',
    proRatedAL:    'A joining year’s leave entitlement in days. A number of days off, not pay.',
    lieuDays:      'A Dispatcher’s days in lieu for bank holidays worked, a year’s count as the roster '
        + 'clerks credit it (owner, 29 Nov 2026). The same kind as `proRatedAL`: days off, not pay, '
        + 'and no reason for any day.',
    rosterChanges: 'Scheduled moves between patterns — dates and pattern names, nothing personal.',
    roleHistory:   'The grades held before the current `role`, each with its last day — `role`, dated '
        + '(owner, 13 Nov 2026). It adds nothing a stranger could not already read: a change of grade '
        + 'comes with a move onto that grade’s roster, which `rosterChanges` already dates.',
    permanentShift:'Forces an early/late badge. A display hint.',
    bilingualContract: 'Whether this CEA holds a bilingual contract, which carries 34 days\u2019 '
        + 'leave rather than 32. A contractual grade, not a language skill and not a health or '
        + 'personal fact \u2014 the same class of thing as `role`, which is already public. It '
        + 'cannot be derived from `rosterType`: a CEA on a plain contract is routinely placed on '
        + 'a bilingual line until a CEA one frees up.',
});

/**
 * What may sit INSIDE a field whose value is an object (whole-app review, I10). The checks below
 * read `Object.keys(member)`, which stops at the top level — so a `reason` added to a roster move,
 * or anything tucked into `proRatedAL`, would publish unclassified while this file stayed green.
 * Every object-valued field must have its inside described here, or the nested check fails.
 *
 * `entries` — an array of records, each limited to the listed fields.
 * `by-year` — `{ [year]: number }` and nothing else, so no other kind of value can ride in it.
 */
const PUBLIC_NESTED_SHAPES = /** @type {const} */ ({
    rosterChanges: {
        kind: 'entries',
        fields: {
            from:        'The date the move takes effect — the week they appear on the new pattern.',
            rosterType:  'The pattern moved to. Public, as the top-level field is.',
            currentWeek: 'Where in the new pattern. Public, as the top-level field is.',
        },
    },
    proRatedAL: { kind: 'by-year' },
    lieuDays: { kind: 'by-year' },
    roleHistory: {
        kind: 'entries',
        fields: {
            role:  'A grade held before the current one. Public, as `role` is.',
            until: 'The last day it applied — the day before the move to the next grade.',
        },
    },
});

const GRADES = new Set(['CEA', 'CES', 'Dispatcher', 'Management', 'Other Staff']);
const PATTERNS = new Set(['main', 'bilingual', 'fixed', 'ces', 'dispatcher']);
/** "A. Surname": an initial, a full stop, a space, then letters, hyphens and apostrophes — no digit, no space, no bracket. */
const PUBLIC_NAME = /^[A-Z]\. [A-Z][A-Za-z’'-]*[a-z]$/;
const isFlag = (/** @type {unknown} */ v) => typeof v === 'boolean';
const isWeek = (/** @type {unknown} */ v) => Number.isInteger(v) && /** @type {number} */ (v) >= 1 && /** @type {number} */ (v) <= 99;
const isDay = (/** @type {unknown} */ v) => v instanceof Date && !Number.isNaN(v.getTime())
    && v.getHours() === 0 && v.getMinutes() === 0 && v.getSeconds() === 0 && v.getMilliseconds() === 0;
/** `{ [year]: days }` — a year the Calendar can open, and a count of days no larger than a year's leave could be. */
const isDaysByYear = (/** @type {any} */ v) => !!v && typeof v === 'object' && !Array.isArray(v)
    && Object.entries(v).every(([year, days]) => Number(year) >= CONFIG.MIN_YEAR && Number(year) <= CONFIG.MAX_YEAR
        && typeof days === 'number' && days >= 0 && days <= 60);
/** A list of records, each field of each held to its own rule (a field the record lacks is not asked for). */
const isEntries = (/** @type {Record<string, (v: unknown) => boolean>} */ rules) => (/** @type {any} */ v) =>
    Array.isArray(v) && v.every(entry => !!entry && typeof entry === 'object'
        && Object.entries(entry).every(([f, x]) => !rules[f] || rules[f](x)));

/**
 * What each classified field's VALUE may be. The classification above is of a field's PURPOSE, and a
 * purpose is only as public as what is actually written in it: `role: 'CEA'` is a grade, and `role`
 * with a note after the grade is the note, published. Every rule is a closed vocabulary or a bounded
 * number, so the only free text in the table is the surname in `name`.
 */
const PUBLIC_MEMBER_VALUES = /** @type {const} */ ({
    name:              (/** @type {unknown} */ v) => typeof v === 'string' && PUBLIC_NAME.test(v),
    role:              (/** @type {unknown} */ v) => GRADES.has(/** @type {string} */ (v)),
    rosterType:        (/** @type {unknown} */ v) => PATTERNS.has(/** @type {string} */ (v)),
    currentWeek:       isWeek,
    hidden:            isFlag,
    managerOnly:       isFlag,
    otherStaff:        isFlag,
    noProRate:         isFlag,
    bilingualContract: isFlag,
    startDate:         isDay,
    proRatedAL:        isDaysByYear,
    lieuDays:          isDaysByYear,
    permanentShift:    (/** @type {unknown} */ v) => v === 'early' || v === 'late',
    rosterChanges:     isEntries({ from: isDay, rosterType: v => PATTERNS.has(/** @type {string} */ (v)), currentWeek: isWeek }),
    roleHistory:       isEntries({ role: v => GRADES.has(/** @type {string} */ (v)), until: isDay }),
});

describe('roster-data.js is world-readable, so what it carries is a decision', () => {
    test('every field shipped in teamMembers has been classified as public', () => {
        const seen = new Set();
        for (const m of teamMembers) Object.keys(m).forEach(k => seen.add(k));
        const unclassified = [...seen].filter(k => !(k in PUBLIC_MEMBER_FIELDS)).sort();
        assert.deepEqual(unclassified, [],
            `roster-data.js ships to anyone who asks — no session, no PIN (AUTH_AND_SESSIONS.md → "Public by decision"). These `
            + `fields are not in the public classification list:\n    ${unclassified.join(', ')}\n`
            + 'Decide whether a stranger may read them. If yes, add each to PUBLIC_MEMBER_FIELDS '
            + 'with a one-line reason. If no, it belongs in Firestore behind a claim, not in this file.');
    });

    test('and the list has not drifted into naming fields nobody ships', () => {
        // A stale allowlist is how the guard loosens without anybody deciding to loosen it: an entry
        // left behind after a field is removed silently re-permits it years later. `permanentShift`
        // is the one deliberate exception — it is documented in the field reference in
        // .claude/rules/roster-data.md and no current member uses it, so it may sit here unused.
        const seen = new Set();
        for (const m of teamMembers) Object.keys(m).forEach(k => seen.add(k));
        const unused = Object.keys(PUBLIC_MEMBER_FIELDS)
            .filter(k => !seen.has(k) && k !== 'permanentShift');
        assert.deepEqual(unused, [],
            `PUBLIC_MEMBER_FIELDS permits fields no member carries: ${unused.join(', ')}. `
            + 'Remove them, so the list keeps describing what is actually published.');
    });

    test('and every field NESTED inside one has been classified too', () => {
        /** @type {string[]} */ const offenders = [];
        for (const m of teamMembers) {
            for (const [k, v] of Object.entries(m)) {
                if (v === null || typeof v !== 'object' || v instanceof Date) continue;
                const shape = /** @type {any} */ (PUBLIC_NESTED_SHAPES)[k];
                if (!shape) { offenders.push(`${k}: holds an object whose inside nobody has classified`); continue; }
                if (shape.kind === 'entries') {
                    if (!Array.isArray(v)) { offenders.push(`${k}: expected a list of records`); continue; }
                    for (const entry of v) {
                        for (const f of Object.keys(entry)) if (!(f in shape.fields)) offenders.push(`${k}[].${f}`);
                    }
                } else {
                    for (const [year, days] of Object.entries(v)) {
                        if (!/^\d{4}$/.test(year) || typeof days !== 'number') offenders.push(`${k}.${year}`);
                    }
                }
            }
        }
        assert.deepEqual([...new Set(offenders)].sort(), [],
            'roster-data.js ships to anyone who asks, and these NESTED fields are not classified. '
            + 'Decide whether a stranger may read each; if yes, describe it in PUBLIC_NESTED_SHAPES '
            + 'with a reason, and if no, it belongs in Firestore behind a claim.');
    });

    test('and every VALUE is in its field’s vocabulary — a name, a grade, a pattern, a number, a flag or a date', () => {
        assert.deepEqual(Object.keys(PUBLIC_MEMBER_VALUES).sort(), Object.keys(PUBLIC_MEMBER_FIELDS).sort(),
            'every classified field needs a rule for what its value may be, and no rule may outlive its field');
        /** @type {string[]} */ const offenders = [];
        teamMembers.forEach((m, i) => {
            for (const [k, v] of Object.entries(m)) {
                const allowed = /** @type {Record<string, (v: any) => boolean>} */ (PUBLIC_MEMBER_VALUES)[k];
                if (allowed && !allowed(v)) offenders.push(`teamMembers[${i}].${k}`);
            }
        });
        // Named by position and field only: the value may be the very thing that must not be repeated.
        assert.deepEqual(offenders, [],
            'the member table ships to anyone who asks, and these values are outside what their field may '
            + 'hold (a grade, a pattern name, a week, a flag, a midnight date, a count of days — see '
            + 'PUBLIC_MEMBER_VALUES). A field is classified by what it is FOR; a note, a number or a date put '
            + 'into it is published unclassified. If a new grade or pattern is the cause, add it to the rule.');
    });

    test('the fields deliberately kept OUT stay out', () => {
        // Named rather than implied. Each of these has a real home behind a claim, and each is the
        // shape of thing somebody would reasonably reach for when adding to a member record.
        const NEVER = ['workEmail', 'email', 'phone', 'mobile', 'address', 'homeStation',
                       'password', 'uid', 'payRate', 'salary', 'nino', 'dob', 'dateOfBirth'];
        const seen = new Set();
        for (const m of teamMembers) Object.keys(m).forEach(k => seen.add(k));
        for (const k of NEVER) {
            assert.ok(!seen.has(k),
                `teamMembers carries "${k}", which is served to anyone who asks. The work email `
                + 'lives in the `staffContact` collection, readable only by its owner and the admin '
                + '— that is the pattern to follow.');
        }
    });
});

// ── CONFIG, AND EVERY OTHER DATA EXPORT (test audit, 7 Nov 2026) ─────────────────────────────────
//
// The checks above stop at `teamMembers`, and the same world-readable file ships everything else
// it exports. Six `CONFIG` keys carry people — who holds the admin and manager claims, who may
// open the Link Designer and New link workspaces, the Calendar's default member, and the bug-report
// mailbox (a seventh, the archived Overtime beta's list, has gone) — and none of it was classified anywhere. Measured: a NAMED
// list added to CONFIG passed all 4,231 hygiene tests. These close that the same way the member
// fields are closed: a key or an export nobody has classified fails, and the way past is to decide.

/**
 * Every key of `CONFIG`, classified as safe to publish. Every one of these reaches anyone who asks.
 * A key that NAMES people (or carries an address) must also be in `CONFIG_KEYS_NAMING_PEOPLE`.
 */
const PUBLIC_CONFIG_KEYS = /** @type {const} */ ({
    MAIN_ROSTER_WEEKS:                'The length of a rota cycle. On the printed roster.',
    BILINGUAL_ROSTER_WEEKS:           'The length of a rota cycle. On the printed roster.',
    CES_ROSTER_WEEKS:                 'The length of a rota cycle. On the printed roster.',
    DISPATCHER_ROSTER_WEEKS:          'The length of a rota cycle. On the printed roster.',
    PAYDAY_INTERVAL_DAYS:             'Paydays fall every four weeks: the company calendar, nobody’s pay.',
    FIRST_PAYDAY:                     'A company payday date. Carries no figure.',
    MAIN_ROSTER_REFERENCE_DATE:       'The date a rota cycle is counted from.',
    BILINGUAL_ROSTER_REFERENCE_DATE:  'The date a rota cycle is counted from.',
    CES_ROSTER_REFERENCE_DATE:        'The date a rota cycle is counted from.',
    DISPATCHER_ROSTER_REFERENCE_DATE: 'The date a rota cycle is counted from.',
    MIN_YEAR:                         'The earliest year the Calendar navigates to.',
    MAX_YEAR:                         'The latest year the Calendar navigates to.',
    EARLY_START_THRESHOLD:            'Where an Early begins. A display rule.',
    EARLY_SHIFT_THRESHOLD:            'Where a Late begins. A display rule.',
    NIGHT_START_THRESHOLD:            'Where a Night begins. A display rule.',
    DEFAULT_MEMBER_NAME:              'The member the Calendar opens on when nobody is chosen: a name '
        + 'teamMembers publishes already.',
    ADMIN_NAMES:                      'Who holds the admin claim. Published because the client draws its '
        + 'buttons from it; the claim itself is set server-side and is what the rules check, so '
        + 'reading the name grants nothing.',
    MASTER_ADMIN:                     'Which admin is the owner. Same standing as ADMIN_NAMES: it grants nothing.',
    LINKS_DESIGNERS:                  'Who may still write the removed Link Designer page\'s saved designs. Same standing: the '
        + '`linksDesigner` claim is set server-side and is the control.',
    NEWLINK_PREVIEW:                  'Who may open the New link besides its audience (its preview until '
        + 'v25.60). Page access only, over files that are public anyway.',
    MANAGER_NAMES:                    'Who holds the manager claim. Same standing as ADMIN_NAMES.',
    GRADE_ORDER:                      'The order grades are grouped in a picker.',
    WORK_EMAIL_DOMAIN:                'The company’s email domain, on every email it sends.',
    FORCE_PASSWORD_SET:               'A feature switch.',
    PASSWORD_RESET_REQUESTS:          'A feature switch.',
    CLAIM_EPOCH:                      'A counter that asks each device to refresh its sign-in token.',
    SUPPORT_EMAIL:                    'Where bug reports go: a work mailbox the app hands to every user '
        + 'by design.',
});

/** The CONFIG keys whose values name people or carry an address. Publishing a name is the decision
 *  most worth seeing, so it is recorded here rather than left implicit in a reason. */
const CONFIG_KEYS_NAMING_PEOPLE = new Set([
    'DEFAULT_MEMBER_NAME', 'ADMIN_NAMES', 'MASTER_ADMIN', 'LINKS_DESIGNERS', 'NEWLINK_PREVIEW',
    'MANAGER_NAMES', 'SUPPORT_EMAIL',
]);

/**
 * Every DATA export (anything that is not a function) of the three world-readable roster modules.
 * Functions are code, and the code is public by nature; data is what this file is about. The two
 * sub-modules are read too, so an export added there and not re-exported is not missed.
 */
const PUBLIC_DATA_EXPORTS = /** @type {const} */ ({
    APP_VERSION:      'The release number, shown in About.',
    CONFIG:           'Classified key by key in PUBLIC_CONFIG_KEYS.',
    teamMembers:      'Classified field by field in PUBLIC_MEMBER_FIELDS.',
    weeklyRoster:     'A shift pattern. Public by the owner’s decision (AUTH_AND_SESSIONS.md → "Public by decision").',
    bilingualRoster:  'A shift pattern. Public by the owner’s decision (AUTH_AND_SESSIONS.md → "Public by decision").',
    cesRoster:        'A shift pattern. Public by the owner’s decision (AUTH_AND_SESSIONS.md → "Public by decision").',
    dispatcherRoster: 'A shift pattern. Public by the owner’s decision (AUTH_AND_SESSIONS.md → "Public by decision").',
    fixedRoster:      'The fixed patterns. Public by the owner’s decision (AUTH_AND_SESSIONS.md → "Public by decision").',
    FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS: 'Which fixed patterns rest on bank holidays: part of those patterns, public as they are.',
    ROSTER_TYPES:     'The roster types: the shift patterns above, with each one’s cycle length and its week name.',
    TEAM_GRADES:      'The grade groups Team Week offers.',
    DAY_NAMES:        'Calendar words.',
    MONTH_ABB:        'Calendar words.',
    MONTH_NAMES:      'Calendar words.',
    SHIFT_KIND_LABELS: 'Calendar words: the name of each kind of shift.',
    SHIFT_TIME_REGEX: 'A pattern for reading a shift time.',
    SWIPE_THRESHOLD:  'Gesture tuning.',
    SWIPE_VELOCITY:   'Gesture tuning.',
});

/** Every non-function export of the three modules, by name. */
function dataExports() {
    const names = new Set();
    for (const mod of [rosterData, rosterMemberData, rosterCycleData]) {
        for (const [k, v] of Object.entries(mod)) if (typeof v !== 'function') names.add(k);
    }
    return names;
}

describe('…and so is everything else roster-data.js exports', () => {
    test('every CONFIG key has been classified as public', () => {
        const unclassified = Object.keys(CONFIG).filter(k => !(k in PUBLIC_CONFIG_KEYS)).sort();
        assert.deepEqual(unclassified, [],
            `CONFIG ships to anyone who asks, and these keys are not classified:\n    ${unclassified.join(', ')}\n`
            + 'Decide whether a stranger may read each. If yes, add it to PUBLIC_CONFIG_KEYS with a '
            + 'one-line reason (and to CONFIG_KEYS_NAMING_PEOPLE if it names anybody). If no, it '
            + 'belongs in Firestore behind a claim.');
    });

    test('and the CONFIG list has not drifted into naming keys nobody ships', () => {
        const stale = Object.keys(PUBLIC_CONFIG_KEYS).filter(k => !(k in CONFIG));
        assert.deepEqual(stale, [], `PUBLIC_CONFIG_KEYS permits keys CONFIG no longer has: ${stale.join(', ')}. Remove them.`);
        const staleNaming = [...CONFIG_KEYS_NAMING_PEOPLE].filter(k => !(k in CONFIG));
        assert.deepEqual(staleNaming, [], `CONFIG_KEYS_NAMING_PEOPLE lists keys CONFIG no longer has: ${staleNaming.join(', ')}.`);
    });

    test('a CONFIG key that names a member, or carries an address, says so', () => {
        // Read from the VALUES, so a key that starts carrying names — a new one, or an old one put to
        // a new use — is caught even when its reason was written for something else.
        const names = new Set(teamMembers.map(m => m.name));
        const naming = (/** @type {unknown} */ v) => {
            const strings = typeof v === 'string' ? [v]
                : Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
            return strings.some(s => names.has(s) || /@/.test(s));
        };
        const undeclared = Object.entries(CONFIG)
            .filter(([k, v]) => naming(v) && !CONFIG_KEYS_NAMING_PEOPLE.has(k))
            .map(([k]) => k).sort();
        assert.deepEqual(undeclared, [],
            `These CONFIG keys name a member or carry an address, and are not declared as doing so: `
            + `${undeclared.join(', ')}. Publishing a name is a decision; record it in `
            + 'CONFIG_KEYS_NAMING_PEOPLE, or move the names behind a claim.');
        assert.ok(naming(CONFIG.ADMIN_NAMES) && naming(CONFIG.SUPPORT_EMAIL),
            'the detector must recognise the two kinds it exists for, or the check above proves nothing');
    });

    test('every data export of the roster modules has been classified, and no entry is stale', () => {
        const shipped = dataExports();
        const unclassified = [...shipped].filter(k => !(k in PUBLIC_DATA_EXPORTS)).sort();
        assert.deepEqual(unclassified, [],
            `These exports ship to anyone who asks and are not classified:\n    ${unclassified.join(', ')}\n`
            + 'Add each to PUBLIC_DATA_EXPORTS with a reason, or keep the data out of a public file.');
        const stale = Object.keys(PUBLIC_DATA_EXPORTS).filter(k => !shipped.has(k));
        assert.deepEqual(stale, [], `PUBLIC_DATA_EXPORTS permits exports nothing ships: ${stale.join(', ')}. Remove them.`);
    });
});

// ── THE MEMBER TABLE'S COMMENTS ARE PUBLISHED TOO ───────────────────────────────────────────────
//
// The checks above read the DATA, and a comment is not data: it ships in the same world-readable file
// and no field check can see it. A row's comment states the technical rule the row needs (a
// reference-anchored `currentWeek`, an entry never to delete, a shared fixed pattern) and nothing about
// the person: no date, no history, no quote, no leave figure and nothing about where one came from.
// The patterns are deliberately blunt: a word that belongs to somebody's story fails even where it is
// innocent, and the fix is to say the rule without it. A failure names line numbers only, so the text
// it caught is not repeated into a CI log.

/** Case-sensitive, because "may" is also a word. */
const MONTH = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/;
const PERSONAL_COMMENT = [
    /\b(left|leaver|leavers|leaving|workbook|provisional|owner|agreed|mistake|slip|corrected)\b|start date/i,
    /\b(trainee|he|she|his|her|hers|him)\b/i,                // a colleague's gender, or that they are a trainee: not the pattern's business
    MONTH,
    /\b(19|20)\d{2}\b/,                                  // a year
    /\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/,                  // 20/09, 20/09/26
    /\b\d{1,2}(st|nd|rd|th)\b/,                          // 4th
    /\bv\d+\.\d+\b/,                                     // a release: history belongs in git log
    /\b\d+(\.\d+)?\s*(days?|day[’']s|days[’'])/i, // a leave figure in words
    /\bday-count of\b/i,
    // Absence or health, named — or implied without being named: "dated from her return" survived a first version
    // of this check beside a named row (10 Nov 2026). The reason for an absence is never stored (CLAUDE.md, 🪑).
    /\babsen(ce|ces|t)\b|\bsick|\billness|\binjur|\bmedical|\bhealth|maternity|paternity|bereave|compassionate|pregnan|disabilit|\bGDPR\b|🪑|🤒/i,
    /\b(her|his|their) return\b|\breturn(s|ed|ing)? to work\b|\bback (at|to) work\b|\boff work\b|\bwhile (she|he|they) (is|are|was|were) away\b/i,
    // How to reach somebody, and where they are from (test audit, 22 Dec 2026): a telephone number, an
    // address and a home town each passed every pattern above.
    /\S@\S/,                                             // an address — `// @ts-check` has nothing before its @
    /\d(?:[ -]?\d){5,}/,                                 // six digits or more, spaced or not: a telephone, payroll or NI number
    /\b(lives|living) (in|at|near|with)\b|\b(home|born|birthday|address|phone|telephone|mobile|e-?mail|postcode|family|child|children)\b/i,
];

/**
 * Every comment in a source text, with the line it starts on. The member table's strings carry no `//`.
 * @param {string} text
 * @returns {{ at: number, comment: string }[]}
 */
function commentsOf(text) {
    /** @type {{ at: number, comment: string }[]} */
    const out = [];
    text.split('\n').forEach((line, i) => {
        const k = line.indexOf('//');
        if (k >= 0) out.push({ at: i + 1, comment: line.slice(k) });
    });
    for (const m of text.matchAll(/\/\*[\s\S]*?\*\//g)) {
        out.push({ at: text.slice(0, m.index).split('\n').length, comment: m[0] });
    }
    return out;
}

/** @param {string} comment */
const isPersonal = comment => PERSONAL_COMMENT.some(re => re.test(comment));

describe('roster-member-data.js is world-readable, and so are its comments', () => {
    test('the detector catches each kind it exists for, on invented text', () => {
        const caught = [
            '// A. Test left the station', '// a leaver kept hidden', '// from the clerks’ workbook',
            '// START DATE 01/01', '// provisional until confirmed', '// (owner, 3 Mar 2030)',
            '// moved on Sun 7 Jun', '// read in 2031', '// the 4th of the month', '// until v1.23',
            '// so 6 days', '// a day-count of 8', '/* an earlier mistake */',
            '// not a pattern of his own', '// i.e. her line', '// a trainee on pattern 3',
            '// recorded as Absent days', '// on maternity leave', '// dated from their return', '// back at work on Monday',
            '// while they are away',
            '// ring 07700 900123', '// payroll 123456', '// q.test@example.invalid', '// lives in Testville',
            '// the home station is Testbury', '// born in the spring', '// on a personal mobile',
        ];
        for (const c of caught) assert.ok(isPersonal(c), `the detector missed an invented case: ${c}`);
        const allowed = [
            '// `currentWeek: 5` is REFERENCE-ANCHORED (one above the next row’s 6)',
            '// Never delete the entry; end the move by adding one.',
            '// fixed pattern 4 is SHARED with two other rows', '// Mon–Fri 09:00–16:00',
            '// may hold a value', '// Leave follows the contract, not the line.',
            '// @ts-check', '// the reasons live outside this file', '// 2 is Mon–Fri 09:00–16:00; 3 is training with no times', '// the main link on wk10',
        ];
        for (const c of allowed) assert.ok(!isPersonal(c), `the detector refuses a technical rule: ${c}`);
        assert.deepEqual(commentsOf('a\n/* x\ny */ b // z').map(c => c.at).sort(), [2, 3],
            'the comment reader must find both kinds of comment, on the line each starts');
    });

    test('no comment in the member table carries a date, history, a quote or a leave note', () => {
        const text = readFileSync(new URL('../roster-member-data.js', import.meta.url), 'utf8');
        const comments = commentsOf(text);
        assert.ok(comments.length > 20, 'the member table’s comments were not read: this test is checking nothing');
        const hits = comments.filter(({ comment }) => isPersonal(comment)).map(({ at }) => `roster-member-data.js:${at}`);
        assert.deepEqual(hits, [],
            'a comment in the WORLD-READABLE member table says something about a person (a date, history, a '
            + 'quote, a leave figure or where one came from). State only the technical rule the row needs: a '
            + 'reference-anchored currentWeek, an entry never to delete, a shared fixed pattern.');
    });

    test('and the file holds the one table and nothing beside it', () => {
        // Every check above reads `teamMembers` or a comment. A second declaration in the file — exported
        // or not — is neither, and ships all the same: an unexported `const` of invented telephone numbers
        // above the table passed this whole file (test audit, 22 Dec 2026).
        const text = readFileSync(new URL('../roster-member-data.js', import.meta.url), 'utf8');
        const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').trim();
        const statements = code.match(/^[ \t]*(export|import|const|let|var|function|class)\b[^\n]*/gm) ?? [];
        assert.deepEqual(statements, ['export const teamMembers = ['],
            'roster-member-data.js declares something besides `teamMembers`. Everything in this file is '
            + 'published; data that is not a member row belongs in a file that is classified for it.');
        assert.ok(code.startsWith('export const teamMembers = [') && code.endsWith('];'),
            'the member table must be the whole of the file’s code, from its first character to its last');
    });
});

// ── THE OPERATIONS PAGE'S SERVED FILES NAME NOBODY (5 Dec 2026) ─────────────────────────────────
//
// The Operations page handles what is NOT public: the clerks' leave file (who is missing from it, whose
// leave is being added or removed) and the password-reset queue. Its modules and stylesheets are served
// from both origins like every other file, comments included, so a comment that explains a wrapping fix
// by quoting the colleague's name as it wrapped ("A." / "Surname") records that person beside a leave or
// reset fact. Four such comments shipped, in a JavaScript module and three stylesheets, and no check read
// them. The rule is blunt on purpose: the page's own files carry NO roster surname at all, in code,
// copy or comment, because every name it shows comes from data at run time. A comment that needs an
// example uses an invented one ("A." / "Surname"). A failure names line numbers only.

/** The Operations page's served files: its page, styles and modules, the leave sheet's, the booked-leave card's
 *  (`al-line-move*`: whose leave a move touches) and the roster review's. */
const OPERATIONS_FILE = /^(operations[\w-]*\.(js|css|html)|al-leave-[\w-]+\.js|al-line-move[\w-]*\.js|doc-upload\.js|roster-cell-rules\.js|roster-review-[\w-]+\.js|roster-entry-control\.js|roster-import-[\w-]+\.js|roster-alignment\.js|upload-commit\.js)$/;

/**
 * Every line of a text that carries one of these surnames as a whole word, in either name form
 * ("A. Surname", or a quote split across a wrap, "A." / "Surname"). Case-sensitive: a surname is
 * written with its capital, and lower-case words of the same spelling are ordinary prose.
 * @param {string} text @param {string[]} surnames
 * @returns {number[]} 1-based line numbers
 */
function surnameLines(text, surnames) {
    const res = surnames.map(s => new RegExp(`(^|[^\\w-])${s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?![\\w-])`));
    /** @type {number[]} */
    const out = [];
    text.split('\n').forEach((line, i) => { if (res.some(re => re.test(line))) out.push(i + 1); });
    return out;
}

/** Every roster surname, hidden rows included: a leaver is still a person. */
const SURNAMES = [...new Set(teamMembers.map(m => /^[A-Z]\.\s*(.+)$/.exec(m.name)?.[1]).filter(Boolean))];

describe('the Operations page handles leave and reset facts, so its served files name nobody', () => {
    test('the detector catches a name in either form, and lets a lower-case word through', () => {
        const fake = ['Example', 'Smith-Jones'];
        assert.deepEqual(surnameLines('/* the list broke "Q." / "Example" across lines */', fake), [1]);
        assert.deepEqual(surnameLines('// …leave for Q. Smith-Jones at 320px', fake), [1]);
        assert.deepEqual(surnameLines('a\n.x { } /* names mid-word ("Q." / "Example") */', fake), [2]);
        assert.deepEqual(surnameLines('// for example, an Examples list, a Jones-ish word', fake), []);
        assert.deepEqual(surnameLines('// "A." / "Surname" broke across two', fake), []);
    });

    test('no served Operations file carries a roster surname, in code, copy or comment', () => {
        assert.ok(SURNAMES.length > 20, 'the roster’s surnames were not read: this test is checking nothing');
        const root = new URL('../', import.meta.url);
        const files = readdirSync(root).filter(f => OPERATIONS_FILE.test(f));
        assert.ok(files.length > 25, `only ${files.length} Operations files were found: this test is checking nothing`);
        const hits = files.flatMap(f => surnameLines(readFileSync(new URL(f, root), 'utf8'), SURNAMES).map(n => `${f}:${n}`));
        assert.deepEqual(hits, [],
            'a served Operations file names a colleague. The page shows leave-file and reset-queue facts, so a '
            + 'name in its code or comments sits beside them on a public URL. Use an invented example '
            + '("A." / "Surname") or "a member".');
    });
});
