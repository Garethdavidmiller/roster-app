// @lane unit functions
/**
 * Unit tests for functions/roster-parse-helpers.js
 *
 * Pure functions only — no Firebase, no secrets, no HTTP.
 * Run: node scripts/run-tests.mjs test/roster-parse-helpers.test.mjs
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed. It is listed in `test:functions`
 * only for convenience (it is about a `functions/` module), and `scripts/test-nodeps.mjs` reads
 * this marker rather than keeping its own exception list.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { teamMembers, getBaseShift, CONFIG } from '../roster-data.js';
import { isCutoffDate } from '../special-days.js';
// Pure, like roster-data.js: the breaker the "consistently shifted read" block hands its rows to.
import { assessRosterAlignment } from '../roster-alignment.js';
import { serveInventedRows, inventedRow } from '../test-fixtures/invented-members.mjs';

// The colleagues here are INVENTED (test-fixtures/invented-members.mjs); the two the shifted-read cases look up on the
// roster are served on it, each on a main-line week.
serveInventedRows(teamMembers, [inventedRow({ name: 'S. Siexample', currentWeek: 17 }), inventedRow({ name: 'M. Roexample', currentWeek: 4 })]);

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);
const {
    normaliseShift,
    buildWeekDates,
    extractAIJson,
    HEADER_TO_INDEX,
    headerToDayIndex,
    mapColumnHeadersToDates,
    buildSafeEntries,
    applyColumnScanCrossCheck,
    normaliseScanValue,
    parseStrictIsoDate,
} = require('./functions/roster-parse-helpers.js');
// A name's account, the pay cycle and an upload's signature left for homes of their own (25 Dec 2026).
const { nameToEmail, nameToPassword } = require('./functions/auth-identity.js');
const { isPayCutoffDay } = require('./functions/pay-cycle.js');
const { fileSignatureMatches } = require('./functions/request-helpers.js');
// A blank cell's own rules have one home (nothing re-exports them).
const { isPhysicallyBlank } = require('./functions/cell-day-rules.js');
// The account rules and the reset-request queue's rules have modules of their own; their tests stayed here.
const {
    parseSetupActionFlags,
    resolveRosterAuthConfig,
    claimsForTier,
    computeOrphanLabels,
    summariseAccountGaps,
    summariseSignIns,
} = require('./functions/account-rules.js');
const { shouldRecordResetRequest, buildResetRequestNotice, shouldNotifyAdmin } = require('./functions/reset-request-rules.js');
const { applySundayScanCorrections, settleDisputedSundays } = require('./functions/roster-sunday-repair.js');
const { blankCellMeaning, isBlankReading, printsNothing } = require('./functions/cell-day-rules.js');
const { applyGeometryWitness } = require('./functions/roster-geometry.js');

// ── fileSignatureMatches ──────────────────────────────────────────────────────

describe('fileSignatureMatches', () => {
    const pdf  = Buffer.from('%PDF-1.7\n%âãÏÓ\n', 'binary');
    const docx = Buffer.from([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00]); // ZIP local-file header

    test('accepts only real bytes of the type claimed', () => {
        for (const [bytes, type, want, why] of /** @type {[any, string, boolean, string][]} */ ([
            [pdf, 'pdf', true, 'real PDF bytes claimed as pdf'],
            [docx, 'docx', true, 'real DOCX (ZIP) bytes claimed as docx'],
            [pdf, 'docx', false, 'PDF bytes claimed as docx'],
            [docx, 'pdf', false, 'DOCX bytes claimed as pdf'],
            ...[0, 1, 2, 3].map(i => /** @type {[any, string, boolean, string]} */ ([Buffer.from(docx.map((b, k) => (k === i ? b + 1 : b))), 'docx', false, `DOCX byte ${i} wrong`])),
            ...[0, 1, 2, 3, 4].map(i => /** @type {[any, string, boolean, string]} */ ([Buffer.from(pdf.map((b, k) => (k === i ? b + 1 : b))), 'pdf', false, `PDF byte ${i} wrong`])),
            [pdf.subarray(0, 5), 'pdf', true, 'the five bytes and no more'], [docx.subarray(0, 4), 'docx', true, 'the four bytes and no more'],
            [docx, 'txt', false, 'real DOCX bytes under an unknown fileType'],
            [Buffer.alloc(0), 'pdf', false, 'an empty buffer'],
            [Buffer.from([0x25, 0x50]), 'pdf', false, 'a too-short buffer'],
            [Buffer.from([0, 1, 2, 3, 4]), 'pdf', false, 'random bytes'],
            [null, 'pdf', false, 'null'],
            [undefined, 'docx', false, 'undefined'],
            [pdf, 'txt', false, 'an unknown fileType'],
        ])) assert.equal(fileSignatureMatches(bytes, type), want, why);
    });
});

// ── normaliseShift ────────────────────────────────────────────────────────────

describe('normaliseShift', () => {
    test('the single readings: time spellings, codes, RDW encoding, blanks and clocks out of range', () => {
        for (const [cell, want, why] of /** @type {[any, string, string][]} */ ([
            ['0530-1130', '05:30-11:30', 'raw digits without separators'],
            ['05:30 11:30', '05:30-11:30', 'space between start and end time'],
            ['05:30–11:30', '05:30-11:30', 'en-dash separator'],
            ['RD', 'RD', 'RD passes through'],
            ['AL', 'AL', 'AL passes through'],
            ['SPARE', 'SPARE', 'SPARE passes through'],
            ['SP', 'SPARE', 'SP normalised to SPARE'],
            ['SICK', 'SICK', 'SICK passes through'],
            ['OFF', 'OFF', 'OFF passes through'],
            ['RDW 1430-2200', 'RDW|14:30-22:00', 'RDW with raw digit time → pipe encoding'],
            ['14:30-22:00 RDW', 'RDW|14:30-22:00', 'time-FIRST RDW (paper-roster order) → pipe encoding, RDW not dropped'],
            ['1430-2200 RDW', 'RDW|14:30-22:00', 'time-FIRST RDW (paper-roster order) → pipe encoding, RDW not dropped'],
            ['14:30-22:00', '14:30-22:00', 'a bare time (no RDW) does NOT get RDW-encoded'],
            ['al', 'AL', 'lowercase input normalised'],
            ['', 'RD', 'empty string → RD'],
            [null, 'RD', 'non-string input → RD'],
            [undefined, 'RD', 'non-string input → RD'],
            [42, 'RD', 'non-string input → RD'],
            ['29:00-12:00 GER', 'UNKNOWN|29:00-12:00 GER', 'trailing content after an OUT-OF-RANGE leading time → UNKNOWN (surfaced, not silent RD)'],
            ['22:00-06:00', '22:00-06:00', 'night shift time'],
            ['00:00-08:00', '00:00-08:00', 'boundary clock value accepted (00:00)'], ['15:59-23:59', '15:59-23:59', 'and 23:59'],
            // The longest a shift may be is 12 hours: a misread end (owner's screenshot, 24 Dec 2026) is a question.
            ['11:25-10:30', 'UNKNOWN|11:25-10:30', '23 hours'], ['07:00-19:00', '07:00-19:00', 'exactly 12'], ['07:00-19:01', 'UNKNOWN|07:00-19:01', 'a minute over 12'],
            ['RDW 11:25-10:30', 'UNKNOWN|RDW 11:25-10:30', '23 hours of overtime'], ['11:25-10:30 CEA 3', 'UNKNOWN|11:25-10:30 CEA 3', 'with a duty code'],
            // A duty code beside a rest day is not the day; anything else beside it is a question.
            ['RD CEA 3', 'RD', 'duty code'], ['RD CEA BL 4', 'RD', 'duty code'], ['CES 2 R.D.', 'RD', 'either side'], ['OFF D123', 'RD', 'OFF'], ['RD GER', 'RD', 'depot'], ['RD BANK HOLIDAY', 'RD', 'holiday'],
            ['RD RD', 'UNKNOWN|RD RD', 'two rows in one'], ['RD AL', 'UNKNOWN|RD AL', 'two answers'], ['RD 0600', 'UNKNOWN|RD 0600', 'a time'], ['RD RDW', 'UNKNOWN|RD RDW', 'overtime'], ['CEA 3', 'UNKNOWN|CEA 3', 'a duty alone'],
            ['24:00-10:00', 'UNKNOWN|24:00-10:00', 'out-of-range hour only → UNKNOWN'],
            ['06:60-10:00', 'UNKNOWN|06:60-10:00', 'out-of-range minute only → UNKNOWN'],
            ['16:00-24:20', 'UNKNOWN|16:00-24:20', 'a FINISH that is no time of day, though 20:20 would be'],
            ['RDW 25:00-30:00', 'UNKNOWN|RDW 25:00-30:00', 'RDW with out-of-range time → UNKNOWN (surfaced, not a bogus shift)'],
            ['RDW 14:75-22:00', 'UNKNOWN|RDW 14:75-22:00', 'overtime is checked field by field too: its start minutes'], ['RDW 14:30-25:20', 'UNKNOWN|RDW 14:30-25:20', 'and its finishing hour'],
            ['05301130', 'UNKNOWN|05301130', 'digits with no gap are a question, never a guess at where the times part'], ['RDW 05301130', 'UNKNOWN|RDW 05301130', 'as overtime too'],
            ['   ', 'RD', 'whitespace-only string → RD (genuinely blank, not flagged)'],
            // Punctuated paper-roster codes strip to canonical (v16.83) — and dot-stripping never swallows a dotted time.
            ['A/L', 'AL', 'punctuated'], ['A.L.', 'AL', 'punctuated'], ['R.D.', 'RD', 'punctuated'], ['S.P.', 'SPARE', 'punctuated'],
            ['S/P', 'SPARE', 'punctuated'], ['05.30-11.30', '05:30-11:30', 'a dotted time is still a time'],
            // Time-first RDW with a TRAILING annotation keeps RDW: the anchored match rejected " GER" and the cell came
            // back a PLAIN shift, the day saved as normal pay (v16.19 pay-loss fix).
            ['06:00-12:00 RDW GER', 'RDW|06:00-12:00', 'RDW kept past a trailing note'],
            ['0600-1200 GER RDW', 'RDW|06:00-12:00', 'RDW kept past a note before it'],
            // \bRDW\b is word-boundaried, so "HARDWARE" (…hARDWare…) must not trigger the RDW branch.
            ['06:00-12:00 HARDWARE FAULT', '06:00-12:00', 'a word merely CONTAINING rdw'],
            // A non-empty value it cannot parse is NOT defaulted to RD — on a base RD that classifies as MATCH and drops
            // a real shift silently. UNKNOWN goes to review (skip-only, never written), the raw text riding along.
            ['XYZZY', 'UNKNOWN|XYZZY', 'garbage → the UNKNOWN sentinel'],
            ['XYZ RDW', 'UNKNOWN|XYZ RDW', 'an unknown word with an RDW marker is not swallowed by the Other-day grammar'],
            ['RDW', 'RDW', 'bare RDW is still the review sentinel'],
            ['A|B|C', 'UNKNOWN|A B C', 'the sentinel strips pipes from the raw text, so PREFIX|value stays decodable'],
            // Paid absences → SICK, case-insensitive and punctuated, never UNKNOWN: HA (hospital appointment), OD, ML
            // (maternity leave), CL (compassionate leave), and the raw sick code SC — the prompt asks for SICK, but a raw
            // echo must still map, or a genuine absence surfaces as an unreadable cell (v16.68).
            ...['HA', 'OD', 'ML', 'CL', 'ha', 'od', 'ml', 'cl', 'M.L', 'C/L', 'C.L.', 'SC', 'sc', 'O.D.', 'O/D', 'H.A']
                .map(c => /** @type {[string, string, string]} */ ([c, 'SICK', 'a paid-absence code'])),
            // SN is a REST DAY, not an absence — sick on a day not booked to work (v22.53). SC and SN are not synonyms,
            // and the paper roster distinguishes them deliberately: read as SICK from v15.45, an SN against a base WORKED
            // shift wrote Absent onto a day the roster office had marked as not booked.
            ...['SN', 'sn', 'S/N', 'S.N.'].map(c => /** @type {[string, string, string]} */ ([c, 'RD', 'SN is a rest day'])),
            // The Other family's words, every alias, any case; Team Day and Union course are the multi-word labels, and an
            // OCR double space is tolerated.
            ...[['TRG', 'TRG'], ['Training', 'TRG'], ['TRAIN', 'TRG'], ['trg', 'TRG'], ['Induction', 'IND'], ['IND', 'IND'],
                ['Assess', 'ASSESS'], ['Assessment', 'ASSESS'], ['ASSESSMENTS', 'ASSESS'],
                ['Team Day', 'TEAM'], ['TEAM DAY', 'TEAM'], ['team day', 'TEAM'], ['Team', 'TEAM'], ['Team  Day', 'TEAM'],
                ['Union course', 'UNION'], ['UNION COURSE', 'UNION'], ['union course', 'UNION'], ['Union', 'UNION'], ['Union  course', 'UNION'],
                ['MTG', 'MEET'], ['mtg', 'MEET'], ['Meeting', 'MEET'], ['MEETING', 'MEET'], ['Meetings', 'MEET'],
                // The sentinel MEET is its own alias — it is what the prompt asks the model to return, and until v25.38
                // every meeting an obedient model returned reached the review as an unreadable cell.
                ['MEET', 'MEET'], ['meet', 'MEET'],
                // The rest-day marker is kept, in either order, as the canonical "FLAVOUR RDW".
                ['TRG RDW', 'TRG RDW'], ['Training RDW', 'TRG RDW'], ['RDW TRG', 'TRG RDW'], ['IND RDW', 'IND RDW'],
                ['ASSESS RDW', 'ASSESS RDW'], ['Team Day RDW', 'TEAM RDW'], ['RDW Team Day', 'TEAM RDW'],
                ['Union course RDW', 'UNION RDW'], ['RDW Union course', 'UNION RDW'],
                ['MTG RDW', 'MEET RDW'], ['RDW MTG', 'MEET RDW'], ['MEET RDW', 'MEET RDW'], ['RDW MEET', 'MEET RDW'],
            ].map(([c, w]) => /** @type {[string, string, string]} */ ([c, w, 'an Other-day word'])),
            // A timed training cell keeps its times (a CES training week, owner's screenshot, 24 Dec 2026).
            ['TRG 08:00-16:00', 'TRG 08:00-16:00', 'a timed training cell'],
            // Overnight and short ranges are real: the zero-length guard (below) is about EQUALITY, not end < start.
            ['00:00-08:00', '00:00-08:00', 'midnight start'], ['08:00-16:00', '08:00-16:00', 'a day shift'],
            ['RDW 22:00-06:00', 'RDW|22:00-06:00', 'an overnight RDW'], ['08:00-08:01', '08:00-08:01', 'one minute apart'],
        ])) assert.equal(normaliseShift(cell), want, `${why}: ${JSON.stringify(cell)}`);
    });
    // TWO TIME RANGES ARE NOT A TIME AND A NOTE (external review of v26.67): "06:00-10:00 / 14:00-18:00" came back as
    // 06:00-10:00, four worked hours gone with nothing on the review to say so. The whole cell goes to review instead —
    // in every spelling a second range takes — while an ordinary note is still read past.
    test('a second time range sends the whole cell to review — never the first range alone', () => {
        const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
        for (const cell of ['06:00-10:00 / 14:00-18:00', '06:00-10:00 14:00-18:00', '0600-1000/1400-1800', '06:00-10:00 RDW 14:00-18:00',
            // …and joined by whatever the roster happened to print (external review of v26.69)
            '06:00-10:00 / 14:00 to 18:00', '06:00-10:00 / 14:00—18:00', '06:00-10:00 & 14.00 till 18.00', '06:00-10:00 + 600 / 1000', '06:00-10:00 / 2:00-6:00',
            // …and one more time is enough where it is written as a clock: over the same base shift no row would show it (28 Dec 2026)
            '06:00-14:00 FROM 08:00', '06:00-14:00-16.00', 'RDW 06:00-14:00 START 7:00']) {
            const got = quiet(() => normaliseShift(cell));
            assert.match(got, /^UNKNOWN\|two times in one cell \(.+\) — check the PDF$/, `${cell} → ${got}`);
            assert.ok(got.includes(cell.toUpperCase().slice(0, 11)), 'the cell is shown as it was printed');
        }
        assert.equal(normaliseShift('06:00-12:00 GER'), '06:00-12:00', 'a note is still read past');
        assert.equal(quiet(() => normaliseShift('6:00-9:30 GER')), '06:00-09:30', 'and past hours that lost their leading zeros');
        assert.equal(normaliseShift('06:00-12:00 CEA 10'), '06:00-12:00', "a duty code's number is not a time");
        assert.equal(normaliseShift('0600-1200 CEA16'), '06:00-12:00');
        assert.equal(quiet(() => normaliseShift('06:00-12:00 D1234')), '06:00-12:00', "nor is a long duty number, one of them");
    });

    // The other way round was already right ("SC 06:00-14:00"); this one became a plain shift, matched the same base shift,
    // and drew no row: an absence or a day's leave gone without a word (whole-app audit, 22 Dec 2026).
    test('a time with a status code after it goes to review, whatever the code', () => {
        for (const code of ['AL', 'A/L', 'A.L.', 'SC', 'S.C.', 'OD', 'HA', 'ML', 'CL', 'SN', 'SICK', 'SP', 'SPARE', 'RD', 'R.D.', 'OFF', 'NA', 'N/A', 'NS', '(AL)', 'GER SC']) {
            assert.match(normaliseShift(`06:00-14:00 ${code}`), /^UNKNOWN\|/, code);
        }
        for (const note of ['GER', 'CEA 10', 'CEA BL 4', 'D123', 'SCOTT', 'ALBERT', 'CLASS 168']) {
            assert.equal(normaliseShift(`06:00-14:00 ${note}`), '06:00-14:00', note);
        }
        assert.equal(normaliseShift('06:00-14:00 RDW GER'), 'RDW|06:00-14:00', 'overtime keeps its marker');
    });
    // …AND A CELL HOLDING ONLY A LINE IS NOT A BLANK (same review): `|` on a Monday was answered RD, a rest day out of a
    // mark nobody read — on a member whose base is a rest day, a MATCH nobody would see.
    test('a cell of only pipes goes to review — never a rest day', () => {
        const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
        for (const cell of ['|', '||', ' | ', '| |']) {
            assert.equal(quiet(() => normaliseShift(cell)), 'UNKNOWN|only a line was read in this cell — check the PDF', JSON.stringify(cell));
        }
    });

    // ── THE CODE LIST IS NOT WHY AN ABSENCE ARRIVES AS A REST DAY ──────────────────────────────
    // Written when CL was added (Sep 2026), because the report that prompted it was "OD was picked
    // up as a rest day" and the code list was the first place anyone looked. It was not the cause,
    // and this test says so in the one direction that can go wrong silently: an UNRECOGNISED code
    // must reach the admin, never resolve to rest. A future 'simplification' of the fallthrough to
    // `'RD'` would make every code this app has never heard of vanish into the base roster.
    test('an absence code this parser does not know is UNREADABLE, never a rest day', () => {
        for (const unknown of ['XL', 'PH', 'COMP', 'O D']) {
            const got = normaliseShift(unknown);
            assert.ok(got.startsWith('UNKNOWN|'),
                `normaliseShift(${JSON.stringify(unknown)}) returned ${JSON.stringify(got)}. An `
                + 'unrecognised cell must carry the raw text to the review as UNREADABLE. Returning '
                + "'RD' classifies it as MATCH against a base rest day and drops it silently — the "
                + 'admin never sees that the PDF said anything at all.');
            assert.notEqual(got, 'RD');
        }
    });
    // ── A MEETING IS ALWAYS A MEETING (owner, 6 Nov 2026; v25.38) ───────────────────────────────
    test('a meeting keeps its times — in either order, any time spelling, with or without RDW', () => {
        const CASES = {
            'MTG 10:00-14:00':      'MEET 10:00-14:00',
            '10:00-14:00 MTG':      'MEET 10:00-14:00',
            'MEET 10:00-14:00':     'MEET 10:00-14:00',
            'Meeting 09:30-11:00':  'MEET 09:30-11:00',
            '1000-1400 MTG':        'MEET 10:00-14:00',
            '9:00-12:00 MTG':       'MEET 09:00-12:00',
            'MTG 10.00 - 14.00':    'MEET 10:00-14:00',
            'MTG 10:00–14:00': 'MEET 10:00-14:00',
            'MTG 22:00-02:00':      'MEET 22:00-02:00',
            'MTG RDW 10:00-14:00':  'MEET RDW 10:00-14:00',
            'RDW MTG 10:00-14:00':  'MEET RDW 10:00-14:00',
            '10:00-14:00 MTG RDW':  'MEET RDW 10:00-14:00',
            '10:00-14:00 RDW MTG':  'MEET RDW 10:00-14:00',
            'RDW 10:00-14:00 MTG':  'MEET RDW 10:00-14:00',
            'MEET RDW 10:00-14:00': 'MEET RDW 10:00-14:00',
        };
        for (const [raw, want] of Object.entries(CASES)) assert.equal(normaliseShift(raw), want, raw);
    });
    test('a meeting is never cut down to a plain shift — a cell it cannot read cleanly goes to review', () => {
        // Before v25.38 "10:00-14:00 MTG" took the trailing-content path and came back as a bare
        // 10:00–14:00 SHIFT, the meeting gone with nothing to say so. Anything this reader cannot
        // take whole is a question for the admin, never a guess about which part to drop.
        const warn = console.warn; console.warn = () => {};
        try {
            for (const raw of ['06:00-12:00 MTG CEA 3', 'MTG CEA 3', 'MTG 10:00-10:00', 'MTG 25:00-26:00',
                               'MTG 10:00-12:00 13:00-14:00', '10:00-14:00 MTG GER']) {
                assert.ok(normaliseShift(raw).startsWith('UNKNOWN|'), `${raw} → ${normaliseShift(raw)}`);
            }
        } finally { console.warn = warn; }
    });
    test('only the whole word is a meeting', () => {
        const warn = console.warn; console.warn = () => {};
        try {
            for (const raw of ['MEETS', 'MTGX 10:00-12:00', 'XMTG']) assert.ok(normaliseShift(raw).startsWith('UNKNOWN|'), raw);
        } finally { console.warn = warn; }
    });
    test('every meeting this reads is one the CLIENT reads back as a meeting, times and all', async () => {
        // The other half of the contract: the review writes what this returns as an Other day, and
        // override-utils.js is the grammar the calendar, the pay engine and firestore.rules share.
        const { parseOtherValue } = await import('../override-utils.js');
        for (const [raw, time, rdw] of [['MEET', null, false], ['MTG RDW', null, true],
                                        ['10:00-14:00 MTG', '10:00-14:00', false],
                                        ['RDW 10:00-14:00 MTG', '10:00-14:00', true]]) {
            assert.deepEqual(parseOtherValue(normaliseShift(raw)), { flavour: 'MEET', rdw, time }, raw);
        }
    });

    // OWNER, 24 Dec 2026: "PIDD TRG is a training day", and the rule is right for all of them.
    test('with no time, a cell ending in TRG is training and one starting with Assessment is an assessment day; RDW is kept', () => {
        for (const [raw, want] of [['DISP TRG', 'TRG'], ['Dispatch TRG', 'TRG'], ['PIDD TRG', 'TRG'], ['Two Words TRG', 'TRG'],
            ['RDW DISP TRG', 'TRG RDW'], ['DISP TRG RDW', 'TRG RDW'],
            ['Assessment See AB', 'ASSESS'], ['Assessment See NS', 'ASSESS'], ['Assessments Room D123', 'ASSESS'], ['RDW Assessment See AB', 'ASSESS RDW'],
            ['Assess See AB', 'ASSESS'], ['RDW Assess See AB', 'ASSESS RDW'],
            // Two real times with only a space between are the shift, whatever else the cell says…
            ['06:00 14:00 DISP TRG', 'TRG 06:00-14:00'], ['Assessment 10:00 14:00 See AB', 'ASSESS 10:00-14:00'], ['TRG 930-1730', 'TRG 09:30-17:30']]) {
            assert.equal(normaliseShift(raw), want, raw);
        }
    });

    test('…but never where a lone time is left in the cell, or its other words name another kind of day: the admin decides', () => {
        for (const raw of ['0600-1400 AL TRG', '0600-1400 MTG TRG', '06:00-10:00 14:00-18:00 TRG', '11:25-10:30 TRG', 'DISP 06:00 TRG', 'AL TRG', 'DISP SC TRG', 'MTG TRG', 'DISP RDW X TRG', 'Assessment AL',
            'Assessment See AB SC', 'Assessment Team Day', 'Assessment 10:00', 'Assessment Room 210 09:30', 'D123 08:00 TRG', 'TRG 210 09:30', 'Assessment Room 210 - 09:30', 'D1234 16:00 TRG', 'D1234 1600 TRG', 'Assessment Room 1012 14:00', 'TRG 930 1730', 'Assess AL', 'Assess Team Day', 'Assess Cancelled', 'Assessed', 'DISP TRG CANCELLED', 'See Assessment', 'DISPTRG', 'Medical', 'See AB']) {
            assert.match(normaliseShift(raw, { quiet: true }), /^UNKNOWN\|/, raw);
        }
    });

    test('a time beside a word that says it was not worked is a question: over the same base shift it would vanish', () => {
        for (const word of ['Cancelled', 'CANC', 'Holiday', 'HOL', 'Annual Leave', 'Sickness', 'Absent', 'Not required',
            'Rest day', 'Day in lieu', 'Maternity', 'Paternity', 'Compassionate', 'Bereavement', 'Hospital appt',
            'TOIL', 'Unavailable', 'Unpaid']) {
            assert.match(normaliseShift(`06:00-14:00 ${word}`, { quiet: true }), /^UNKNOWN\|/, word);
        }
        for (const duty of ['CEA BL 4', 'SUP 1', 'Dispatch', 'Shadow Nights', 'HDM', 'BIT', 'GER', 'Holborn', 'Forest Hill']) {
            assert.equal(normaliseShift(`06:00-14:00 ${duty}`, { quiet: true }), '06:00-14:00', duty);
        }
    });

    test('…however the code is joined on: a slash, a dash, a star or a bracket does not hide it', () => {
        for (const cell of ['06:00-14:00/SC', '06:00-14:00 CEA 3/SC', '06:00-14:00-AL', '06:00-14:00 *SC*', '06:00-14:00 SC*', '06:00-14:00 [AL]',
            '06:00-14:00 SC/OD', '06:00-14:00 AL?', 'RDW 06:00-14:00/SC']) {
            assert.equal(normaliseShift(cell), `UNKNOWN|${cell}`, cell);
        }
        for (const cell of ['06:00-14:00 GER', '06:00-14:00 CEA BL 4', '06:00-14:00 D123', '06:00-14:00/CEA 10', '06:00-14:00 SCA', '06:00-14:00 SUP 1']) {
            assert.equal(normaliseShift(cell), '06:00-14:00', `control: ${cell}`);
        }
    });

    test('a time is read behind an RDW marker or the depot code GER, with a duty code after it', () => {
        for (const [raw, want] of [['GER 06:00-12:00', '06:00-12:00'], ['RDW 06:00-12:00 CEA 3', 'RDW|06:00-12:00'], ['06:00-12:00 CEA 9 RDW', 'RDW|06:00-12:00'],
            ['RDW GER 0600-1200', 'RDW|06:00-12:00'], ['GER 06:00-12:00 SC', 'UNKNOWN|GER 06:00-12:00 SC']]) {
            assert.equal(normaliseShift(raw, { quiet: true }), want, raw);
        }
    });

    test('every Other day keeps the times printed with it, in either order — never a plain shift with the code thrown away', () => {
        const DAYS = { TRG: 'TRG', Training: 'TRG', TRAIN: 'TRG', IND: 'IND', Induction: 'IND', ASSESS: 'ASSESS', Assessment: 'ASSESS', TEAM: 'TEAM',
            'Team Day': 'TEAM', UNION: 'UNION', 'Union course': 'UNION', MTG: 'MEET' };
        for (const [word, day] of Object.entries(DAYS)) {
            for (const [raw, want] of [[`10:30-22:30 ${word}`, `${day} 10:30-22:30`], [`${word} 1030-2230`, `${day} 10:30-22:30`],
                [`10:30-22:30 RDW ${word}`, `${day} RDW 10:30-22:30`], [`10:30-22:30 ${word} RDW`, `${day} RDW 10:30-22:30`]]) {
                assert.equal(normaliseShift(raw, { quiet: true }), want, raw);
            }
        }
        assert.equal(normaliseShift('10:30-22:30 DISP TRG', { quiet: true }), 'TRG 10:30-22:30');
        // Not read whole, it is a question; and a word merely CONTAINING a code is not one.
        assert.equal(normaliseShift('06:00-14:00 TRG CEA 3', { quiet: true }), 'UNKNOWN|06:00-14:00 TRG CEA 3');
        assert.equal(normaliseShift('06:00-12:00 INDUSTRY', { quiet: true }), '06:00-12:00');
    });
    test('it says what it did to a cell, unless the caller only classifies one (import-server-8)', () => {
        const lines = [];
        const real = console.warn;
        console.warn = (...a) => lines.push(a.join(' '));
        try {
            normaliseShift('06:00-14:00 | CEA 1');
            normaliseShift('TBC');
            assert.equal(lines.length, 2, 'the model\'s answers keep both diagnostics');
            assert.equal(normaliseShift('06:00-14:00 | CEA 1', { quiet: true }), '06:00-14:00', 'quiet answers the same');
            assert.equal(normaliseShift('TBC', { quiet: true }), 'UNKNOWN|TBC');
            assert.equal(lines.length, 2, 'and logs nothing');
        } finally { console.warn = real; }
    });
    test('what it logs names no cell\'s text — an absence written as a word is its reason (review, Nov 2026)', () => {
        // Beside the member a nearby line names, "hospital" or "compassionate" in the functions log is
        // a reason for an absence, which the app never stores. The review row still carries the text.
        /** @type {string[]} */
        const lines = [];
        const real = console.warn;
        console.warn = (...a) => lines.push(a.join(' '));
        try {
            assert.equal(normaliseShift('06:00-12:00 surgery'), '06:00-12:00');
            assert.equal(normaliseShift('06:00-12:00 RDW surgery'), 'RDW|06:00-12:00');
            assert.equal(normaliseShift('compassionate'), 'UNKNOWN|COMPASSIONATE', 'the review still shows what was read');
        } finally { console.warn = real; }
        assert.equal(lines.length, 3, 'each still says what was done');
        for (const line of lines) assert.doesNotMatch(line, /surgery|compassionate/i, `the log quoted the cell: ${line}`);
    });
});

// ── functions/roster-other-days.js — the server's half of the Other-family grammar (v25.38) ─────

describe('roster-other-days.js — the server reads the flavours the client draws', () => {
    const { OTHER_DAY_ALIASES, readOtherDayCell, namesOtherDay } = require('./functions/roster-other-days.js');
    const sentinels = [...new Set(Object.values(OTHER_DAY_ALIASES))].sort();

    test('every sentinel it writes is a client flavour, and every client flavour can be read', async () => {
        // A value the client grammar cannot parse would reach Firestore and draw as nothing; a client
        // flavour the server cannot read would come back from every upload as an unreadable cell.
        const { OTHER_FLAVOURS } = await import('../override-utils.js');
        assert.deepEqual(sentinels, Object.keys(OTHER_FLAVOURS).sort(),
            'the roster parser and override-utils.js OTHER_FLAVOURS disagree about the Other flavours. '
            + 'Teach the parser the new flavour (an alias row and the pattern), or, if it is genuinely '
            + 'never on a roster, say so here with the reason.');
    });

    test('each sentinel is also its own alias — the prompt asks the model for the sentinel', () => {
        // MEET was the one that was not, until v25.38.
        const anyTime = () => true;
        for (const f of sentinels) {
            assert.equal(OTHER_DAY_ALIASES[f], f, `${f} has no row of its own`);
            assert.equal(readOtherDayCell(f, anyTime), f, `${f} is not read back as itself`);
            assert.equal(readOtherDayCell(`${f} RDW`, anyTime), `${f} RDW`, `${f} RDW`);
        }
    });

    test('namesOtherDay finds a meeting by the whole word, and only the meeting words', () => {
        for (const s of ['MTG', '06:00-12:00 MTG CEA 3', 'MEET RDW', 'MEETING', 'MEETINGS']) assert.ok(namesOtherDay(s), s);
        for (const s of ['MEETS', 'XMTG', '06:00-12:00 GER']) assert.ok(!namesOtherDay(s), s);
    });

    test('namesOtherDay finds every alias\'s word — read from the table, so a new alias is covered', () => {
        for (const alias of Object.keys(OTHER_DAY_ALIASES)) assert.ok(namesOtherDay(`06:00-14:00 ${alias}`), alias);
        for (const s of ['06:00-12:00 GER', '06:00-12:00 CEA 10', 'TRAINS', 'XTRG', 'INDUSTRY', 'TEAMS', 'MEETS']) {
            assert.ok(!namesOtherDay(s), s);
        }
    });
});

// ── buildWeekDates ────────────────────────────────────────────────────────────

describe('buildWeekDates', () => {
    test('7 consecutive dates, the first the Sunday before weekEnding', () => {
        const dates = buildWeekDates('2026-04-04'); // Saturday
        assert.equal(dates.length, 7);
        assert.equal(dates[0], '2026-03-29'); // Sunday
        for (let i = 1; i < 7; i++) {
            const prev = new Date(dates[i - 1] + 'T12:00:00Z');
            const curr = new Date(dates[i]     + 'T12:00:00Z');
            assert.equal(curr - prev, 86_400_000, `gap between index ${i - 1} and ${i}`);
        }
    });
    test('works across month boundary', () => {
        const dates = buildWeekDates('2026-05-02'); // Saturday in May
        assert.equal(dates[0], '2026-04-26'); // Sunday in April
        assert.equal(dates[6], '2026-05-02');
    });
    test('works across the year end, and a leap day', () => {
        assert.deepEqual(buildWeekDates('2027-01-02'), ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
        assert.deepEqual(buildWeekDates('2028-03-04').slice(0, 4), ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']);
    });
});

// ── extractAIJson ─────────────────────────────────────────────────────────────

describe('extractAIJson', () => {
    test('the object is found past a preamble, trailing text or a markdown fence', () => {
        for (const [why, raw] of [['JSON with preamble text', 'Here is the output:\n{"foo": "bar"}'],
                                  ['JSON with trailing text', '{"foo": "bar"}\nDone.'],
                                  ['JSON wrapped in markdown fences', '```json\n{"foo": "bar"}\n```']]) {
            assert.deepEqual(extractAIJson(raw), { foo: 'bar' }, why);
        }
    });
    // The TYPE decides what the admin is told (functions/index.js: any SyntaxError is "the AI returned an
    // unreadable response"); the MESSAGE is what the function log says, and it is the only thing that
    // tells an answer with no object at all (prose) from a broken one. Both are pinned (17 Nov 2026): the
    // early no-brace check changed only the message, so deleting it left every test green.
    test('throws SyntaxError when no JSON found — and the log says there was no object at all', () => {
        assert.throws(() => extractAIJson('no json here'), { name: 'SyntaxError', message: 'No JSON object found in AI response' });
    });
    test('throws SyntaxError on invalid JSON — and the log carries the parser\'s reason', () => {
        assert.throws(() => extractAIJson('{bad json}'),
            (/** @type {any} */ e) => e instanceof SyntaxError && /^No valid JSON object found in AI response: \S/.test(e.message));
    });
    test('nested object', () => {
        const result = extractAIJson('{"parsed": [{"memberName": "G. Miller", "Mon": "RD"}]}');
        assert.equal(result.parsed[0].memberName, 'G. Miller');
    });
    test('skips a BALANCED non-JSON brace pair in the preamble and finds the real object', () => {
        // The pre-fix extractor locked onto the first '{' and threw when its balanced span ({curly})
        // wasn't valid JSON — even though the real object followed. It now keeps scanning.
        const result = extractAIJson('use {curly} placeholders in notes\n{"parsed": [{"Mon": "RD"}]}');
        assert.deepEqual(result, { parsed: [{ Mon: 'RD' }] });
    });
    test('still throws when NO candidate span is valid JSON', () => {
        assert.throws(() => extractAIJson('{nope} and {also nope}'), SyntaxError);
    });
    // REGRESSION (v18.84): the scan used to stop at the first span that PARSED, so a preamble
    // containing a valid JSON literal — "{}" is the realistic one — was returned as the payload and
    // the real roster object discarded. parseRosterPDF then rejected it ("The AI returned an
    // unexpected format") and the whole upload failed even though the AI had answered correctly.
    test('skips a VALID-JSON literal in the preamble and finds the roster object', () => {
        const real = '{"parsed": [{"Mon": "RD"}], "columnHeaders": ["Mon"]}';
        assert.deepEqual(extractAIJson('Blank cells are {} in this output.\n' + real),
            { parsed: [{ Mon: 'RD' }], columnHeaders: ['Mon'] });
        assert.deepEqual(extractAIJson('For example {"a":1} means something.\n' + real),
            { parsed: [{ Mon: 'RD' }], columnHeaders: ['Mon'] });
    });
    test('the full shape wins over an earlier object that only has part of it', () => {
        const real = '{"columnHeaders": ["Mon"], "parsed": [{"Mon": "RD"}]}';
        assert.deepEqual(extractAIJson('e.g. {"parsed": []}\n' + real), { columnHeaders: ['Mon'], parsed: [{ Mon: 'RD' }] });
    });
    test('an object that does not match the roster shape is still returned when nothing better exists', () => {
        // Shape-matching must never turn a previously-working return into a throw: if no span
        // carries parsed[]/columnHeaders[], the first parsed object is returned exactly as before.
        assert.deepEqual(extractAIJson('{"foo": "bar"}'), { foo: 'bar' });
        assert.deepEqual(extractAIJson('note {} here\n{"foo": "bar"}'), {});
    });

    // ── THE SCANNER'S OWN STATE (review, Nov 2026) ───────────────────────────────────────────────
    // Every line of the brace-and-string tracking could be broken with every test above still green:
    // none of them put a brace or a quote inside a string, cut a reply short, or followed one with text.
    test('a brace, or an escaped quote, inside a string is text — it neither ends the string nor the object', () => {
        assert.deepEqual(extractAIJson('{"note": "a \\"}\\" here, and a } too", "columnHeaders": ["Sun"], "parsed": []}'),
            { note: 'a "}" here, and a } too', columnHeaders: ['Sun'], parsed: [] });
    });

    test('the scan starts outside any escape: an empty string first is still an empty string', () => {
        assert.deepEqual(extractAIJson('{"": "", "columnHeaders": ["Sun"], "parsed": []}'), { '': '', columnHeaders: ['Sun'], parsed: [] });
    });

    test('a reply cut off mid-object is refused whole — never mined for an object nested inside it', () => {
        // A truncated answer (the token limit, a dropped stream) holds complete inner objects. One of
        // them carrying `parsed` would be PART of the roster, returned as if it were all of it.
        const cut = '{"columnHeaders": ["Sun"], "parsed": [{"memberName": "A. Person", "Sun": "RD"}], "draft": {"parsed": []}';
        assert.throws(() => extractAIJson(cut), (/** @type {any} */ e) => e instanceof SyntaxError && /^No valid JSON object found in AI response$/.test(e.message));
    });

    test('an answer followed straight away by text is still read', () => {
        assert.deepEqual(extractAIJson('{"columnHeaders": ["Sun"], "parsed": []}.'), { columnHeaders: ['Sun'], parsed: [] });
    });

    test('an answer wrapped in a stray outer brace is still found', () => {
        assert.deepEqual(extractAIJson('{{"columnHeaders": ["Sun"], "parsed": []}}'), { columnHeaders: ['Sun'], parsed: [] });
    });

    test('when nothing parses, the error names the FIRST span\'s failure — the one worth reading in the log', () => {
        let first = '';
        try { JSON.parse('{bad one}'); } catch (e) { first = /** @type {Error} */ (e).message; }
        assert.ok(first, 'premise: JSON.parse refused it');
        assert.throws(() => extractAIJson('{bad one} then {worse two}'),
            (/** @type {any} */ e) => e instanceof SyntaxError && e.message === `No valid JSON object found in AI response: ${first}`);
    });
});

// ── HEADER_TO_INDEX ───────────────────────────────────────────────────────────

describe('HEADER_TO_INDEX', () => {
    test('sun, sunday, mon, saturday and thurs map to their day index', () => {
        for (const [key, want] of /** @type {[string, number][]} */ ([['sun', 0], ['sunday', 0], ['mon', 1], ['saturday', 6], ['thurs', 4]])) {
            assert.equal(HEADER_TO_INDEX[key], want, `${key} → ${want}`);
        }
        for (const key of Object.keys(HEADER_TO_INDEX)) assert.equal(HEADER_TO_INDEX[key], HEADER_TO_INDEX[key.slice(0, 3)], `${key} is the day "${key.slice(0, 3)}" is`);
    });
});

// ── headerToDayIndex (shared header→index resolver for the 3 parse layers) ──────

describe('headerToDayIndex', () => {
    test('trimmed, lowercased, by alias or 3-char fallback — and undefined when unrecognised', () => {
        for (const [header, want, why] of /** @type {[string, number | undefined, string][]} */ ([
            ['  Sun ', 0, 'trims and lowercases before lookup'],
            ['TUESDAY', 2, 'trims and lowercases before lookup'],
            // "thursd" isn't a key; slice(0,3) = "thu" → 4.
            ['Thursd', 4, '3-char fallback resolves a long form not in the alias map'],
            ['weds', 3, 'exact alias keys resolve directly'],
            ['saturday', 6, 'exact alias keys resolve directly'],
            ['Payday', undefined, 'unrecognised header'],
            ['', undefined, 'unrecognised header'],
        ])) assert.equal(headerToDayIndex(header), want, `${JSON.stringify(header)}: ${why}`);
    });
});

// ── mapColumnHeadersToDates ───────────────────────────────────────────────────

describe('mapColumnHeadersToDates', () => {
    const DATES = [
        '2026-03-29', // Sun
        '2026-03-30', // Mon
        '2026-03-31', // Tue
        '2026-04-01', // Wed
        '2026-04-02', // Thu
        '2026-04-03', // Fri
        '2026-04-04', // Sat
    ];

    test('a full week, Mon–Sat only, long forms and mixed abbreviations all map', () => {
        for (const [headers, want, why] of /** @type {[string[], string[], string][]} */ ([
            [['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DATES, 'full week'],
            [['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DATES.slice(1), 'Mon–Sat only (no Sunday)'],
            [['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], DATES, 'long-form header names'],
            [['Sun', 'Mon', 'Tues', 'Weds', 'Thurs', 'Fri', 'Sat'], DATES, 'mixed abbreviations'],
        ])) {
            const { columnDates, error } = mapColumnHeadersToDates(headers, DATES);
            assert.equal(error, null, why);
            assert.deepEqual(columnDates, want, why);
        }
    });
    test('an unrecognised or a duplicate header returns an error, and no dates', () => {
        for (const [headers, said] of /** @type {[string[], RegExp][]} */ ([
            [['Sun', 'Xyz'], /unrecognised/i],
            [['Mon', 'Mon', 'Wed', 'Thu', 'Fri', 'Sat'], /duplicate/i],
        ])) {
            const { columnDates, error } = mapColumnHeadersToDates(headers, DATES);
            assert.notEqual(error, null, String(said));
            assert.equal(columnDates, null, String(said));
            assert.match(error, said);
        }
    });
});

// ── buildSafeEntries ──────────────────────────────────────────────────────────

describe('buildSafeEntries', () => {
    const DATES = [
        '2026-03-29', '2026-03-30', '2026-03-31',
        '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ];
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    test('basic entry is built correctly', () => {
        const entries = buildSafeEntries(
            [{ memberName: 'G. Miller', Sun: 'RD', Mon: '05:30-11:30', Tue: '05:30-11:30', Wed: 'RD', Thu: '05:30-11:30', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(entries.length, 1);
        assert.equal(entries[0].memberName, 'G. Miller');
        assert.equal(entries[0].shifts['2026-03-30'], '05:30-11:30');
        assert.equal(entries[0].shifts['2026-03-29'], 'RD');
        // A row that is no row at all loses itself, not everybody else's week with it.
        const junk = /** @type {any[]} */ ([null, 'G. Miller', { Sun: 'RD' }, { memberName: '  ', Sun: 'RD' }]);
        const both = buildSafeEntries([...junk, { memberName: 'G. Miller', Mon: '05:30-11:30', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }], HEADERS, DATES);
        assert.deepEqual(both.map(e => [e.memberName, e.shifts['2026-03-30']]), [['G. Miller', '05:30-11:30']]);
    });
    test('a member listed TWICE keeps the FIRST row — a repeat never replaces a real week (test audit, Nov 2026)', () => {
        // A two-page roster can list somebody on both pages, and a model can invent a row. Without
        // the skip both rows pass, and the client's Map keeps the LAST — the opposite of what is
        // documented — so a repeat silently replaced the member's real week.
        const warn = console.warn; console.warn = () => {};
        try {
            const entries = buildSafeEntries([
                { memberName: 'G. Miller', Sun: 'RD', Mon: '05:30-11:30', Tue: '05:30-11:30', Wed: 'RD', Thu: '05:30-11:30', Fri: 'RD', Sat: 'RD' },
                { memberName: ' G. Miller ', Sun: 'RD', Mon: 'AL', Tue: 'AL', Wed: 'AL', Thu: 'AL', Fri: 'AL', Sat: 'RD' },
            ], HEADERS, DATES);
            assert.equal(entries.length, 1, 'one member, one row');
            assert.equal(entries[0].shifts['2026-03-30'], '05:30-11:30', 'the first row stands');
        } finally { console.warn = warn; }
    });
    test('an EMPTY first row does not stand in front of the member\'s real one (import-server-5)', () => {
        // A real Dispatch sheet prints an empty placeholder above the same member's real row. Kept
        // first, it made the week six "no cell was read" questions and dropped the real one.
        const EMPTY = { memberName: 'G. Miller', Sun: 'BLANK', Mon: 'BLANK', Tue: 'BLANK', Wed: 'BLANK', Thu: 'BLANK', Fri: 'BLANK', Sat: 'BLANK' };
        const REAL  = { memberName: 'G. Miller', Sun: 'BLANK', Mon: '05:30-11:30', Tue: '05:30-11:30', Wed: 'RD', Thu: '05:30-11:30', Fri: 'RD', Sat: 'RD' };
        const warn = console.warn; console.warn = () => {};
        try {
            for (const rows of [[EMPTY, REAL], [REAL, EMPTY], [{ ...EMPTY, Mon: '-', Tue: 'EMPTY' }, REAL]]) {
                const entries = buildSafeEntries(rows, HEADERS, DATES);
                assert.equal(entries.length, 1, 'one member, one row');
                assert.equal(entries[0].shifts['2026-03-30'], '05:30-11:30', 'the row that says something stands');
            }
            const neither = buildSafeEntries([EMPTY, { ...EMPTY }], HEADERS, DATES);
            assert.equal(neither.length, 1, 'two rows that say nothing are still one');
            assert.match(neither[0].shifts['2026-03-30'], /^UNKNOWN\|no Monday cell was read/);
        } finally { console.warn = warn; }
    });

    // ── "NA" AND "NS" ARE REST DAYS, ON EVERY DAY (v25.38) ──────────────────────────────────────
    // The owner's ruling, 6 Nov 2026: "NA and NS should be treated as rest days on the roster
    // uploader", Sundays included. Each earlier rule differed precisely BY DAY, so these pin the
    // answer on all seven, for both codes and every spelling.
    describe('a cell marked "not available"', () => {
        const row = (day, value) => ({
            memberName: 'G. Miller',
            Sun: 'RD', Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD',
            [day]: value,
        });
        const WEEK = [['Sun', '2026-03-29'], ['Mon', '2026-03-30'], ['Tue', '2026-03-31'], ['Wed', '2026-04-01'],
                      ['Thu', '2026-04-02'], ['Fri', '2026-04-03'], ['Sat', '2026-04-04']];

        test('NA is a rest day on every day of the week, in every spelling — never Absent', () => {
            for (const [day, date] of WEEK) {
                for (const token of ['NA', 'N/A', 'na', ' n/a ', 'N.A.', 'n.a']) {
                    assert.equal(buildSafeEntries([row(day, token)], HEADERS, DATES)[0].shifts[date], 'RD', `${day} ${JSON.stringify(token)}`);
                }
            }
        });

        test('NS is a rest day on every day of the week too — the weekday NS is no longer an absence', () => {
            for (const [day, date] of WEEK) {
                for (const token of ['NS', 'ns', ' NS ', 'N.S.']) {
                    assert.equal(buildSafeEntries([row(day, token)], HEADERS, DATES)[0].shifts[date], 'RD', `${day} ${JSON.stringify(token)}`);
                }
            }
        });

        test('and normaliseShift says so itself, so every reader of a cell gets the same answer', () => {
            for (const token of ['NA', 'N/A', 'N.A.', 'NS']) assert.equal(normaliseShift(token), 'RD', token);
        });

        test('neither is confused with a code that merely contains those letters', () => {
            // Both recognisers take the WHOLE cell. A time, or any other status, is untouched.
            const warn = console.warn; console.warn = () => {};
            try {
                for (const v of ['NAT', 'ANA', 'NSA']) {
                    const got = String(buildSafeEntries([row('Mon', v)], HEADERS, DATES)[0].shifts['2026-03-30']);
                    assert.ok(got.startsWith('UNKNOWN|'), `${v} was read as ${got}, not sent to review`);
                }
            } finally { console.warn = warn; }
            assert.equal(buildSafeEntries([row('Mon', 'AL')], HEADERS, DATES)[0].shifts['2026-03-30'], 'AL');
            assert.equal(buildSafeEntries([row('Mon', '06:20-13:35')], HEADERS, DATES)[0].shifts['2026-03-30'], '06:20-13:35');
        });

        test('and an ordinary Sunday value is still read normally — the rule is narrow', () => {
            const e = buildSafeEntries([row('Sun', '08:00-16:00')], HEADERS, DATES);
            assert.equal(e[0].shifts['2026-03-29'], '08:00-16:00');
        });
    });

    test('shift values are normalised', () => {
        const entries = buildSafeEntries(
            [{ memberName: 'L. Spexample', Mon: '0530-1130', Sun: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(entries[0].shifts['2026-03-30'], '05:30-11:30');
    });
    test('member-cell keys are read tolerantly when they drift from columnHeaders (v16.84)', () => {
        // Headers are the abbreviated form, but the AI keyed the member's days as full lowercase
        // names. The old exact-header read missed these → filled RD; the tolerant map recovers them.
        const entries = buildSafeEntries(
            [{ memberName: 'G. Miller', sunday: 'AL', monday: '05:30-11:30', tuesday: 'RD',
               wednesday: 'RD', thursday: 'RD', friday: 'RD', saturday: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(entries[0].shifts['2026-03-29'], 'AL');            // sunday → Sun
        assert.equal(entries[0].shifts['2026-03-30'], '05:30-11:30');  // monday → Mon
        // The other way round, long headers beside short keys: a worked Sunday read as blank would be a rest day.
        const long = buildSafeEntries([{ memberName: 'G. Miller', Sun: '06:00-14:00', Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], DATES);
        assert.equal(long[0].shifts['2026-03-29'], '06:00-14:00');
    });
    // A missing key defaults to RD on a SUNDAY only (since v22.19): the full rule is the "MISSING CELLS" block below.
    test('a missing SUNDAY key defaults to RD — a missing weekday does not', () => {
        const entries = buildSafeEntries(
            [{ memberName: 'N. Tuexample', Mon: 'AL' }], // all other days omitted
            HEADERS, DATES,
        );
        assert.equal(entries[0].shifts['2026-03-29'], 'RD'); // Sun missing → RD
        assert.equal(entries[0].shifts['2026-03-30'], 'AL'); // Mon present
        assert.match(entries[0].shifts['2026-03-31'], /^UNKNOWN\|/, 'Tue missing → a question, never a rest day');
    });
    test('empty memberName is skipped', () => {
        const entries = buildSafeEntries(
            [{ memberName: '', Mon: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(entries.length, 0);
    });
    test('all 7 dates present in shifts', () => {
        const entries = buildSafeEntries(
            [{ memberName: 'A. Haexample', Sun: 'RD', Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(Object.keys(entries[0].shifts).length, 7);
    });
    // ── "the model said empty" vs "the model said nothing" (v22.30) ─────────────────────────
    // Different facts, and only one is evidence. The prompt has required a key for every column
    // header since v22.25, so an ABSENT key means the model disobeyed: a signal about the READ, not
    // about the member. On Sunday both still resolve to RD, so the difference is invisible in the
    // review and the warning is the only place it can surface. It did not: both logged "no cell read
    // for [Sun]", including the case where the cell WAS read and reported empty, so the compliance
    // rate that would settle whether an absent Sunday key should go to review was not measurable.
    // Asserted on the LOG because the behaviour is deliberately unchanged — which is also why the
    // RD assertions below are here: they pin that this split stayed diagnostic.
    describe('a reported blank and an unanswered day are told apart in the warning', () => {
        /** Run `fn` with console.warn captured. @param {() => void} fn */
        const captureWarn = (fn) => {
            const lines = [];
            const real = console.warn;
            console.warn = (...a) => lines.push(a.join(' '));
            try { fn(); } finally { console.warn = real; }
            return lines.join('\n');
        };
        const build = (entry) => buildSafeEntries([{ memberName: 'G. Miller', ...entry }], HEADERS, DATES);
        const FULL_WEEK = { Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' };

        test('Sunday REPORTED blank says so, and is not called unread', () => {
            let out;
            const log = captureWarn(() => { out = build({ Sun: 'BLANK', ...FULL_WEEK }); });
            assert.match(log, /reported blank \[Sun\]/);
            assert.doesNotMatch(log, /NO ANSWER/);
            assert.equal(out[0].shifts[DATES[0]], 'RD', 'behaviour unchanged: a reported-blank Sunday is still RD');
        });

        test('Sunday key ABSENT is reported as no answer, not as a blank the model saw', () => {
            let out;
            const log = captureWarn(() => { out = build({ ...FULL_WEEK }); });
            assert.match(log, /NO ANSWER for \[Sun\]/);
            assert.doesNotMatch(log, /reported blank/);
            assert.equal(out[0].shifts[DATES[0]], 'RD', 'behaviour unchanged: an absent Sunday key is still RD');
        });

        test('an empty-string value counts as reported, not as unanswered', () => {
            const log = captureWarn(() => build({ Sun: '', ...FULL_WEEK }));
            assert.match(log, /reported blank \[Sun\]/);
            assert.doesNotMatch(log, /NO ANSWER/);
        });

        test('both kinds in one row are named separately', () => {
            const log = captureWarn(() => build({ Sun: 'BLANK', Mon: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }));
            assert.match(log, /reported blank \[Sun\]/);
            assert.match(log, /NO ANSWER for \[Tue\]/);
        });

        test('a weekday still fails CLOSED whichever way it went missing', () => {
            const absent = build({ Sun: 'BLANK', Mon: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' });
            const blanked = build({ Sun: 'BLANK', Mon: 'RD', Tue: 'BLANK', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' });
            assert.match(absent[0].shifts[DATES[2]], /^UNKNOWN\|/);
            assert.match(blanked[0].shifts[DATES[2]], /^UNKNOWN\|/);
        });
    });

    test('memberName is trimmed', () => {
        const entries = buildSafeEntries(
            [{ memberName: '  G. Miller  ', Mon: 'RD', Sun: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(entries[0].memberName, 'G. Miller');
    });
});

// ── applySundayScanCorrections ────────────────────────────────────────────────

describe('applySundayScanCorrections', () => {
    const DATES = [
        '2026-03-29', '2026-03-30', '2026-03-31',
        '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ];
    const SUN_DATE = '2026-03-29';

    // No Saturday to anchor a repair on, so these take the "can't cleanly reverse" branch: the
    // Sunday claim is LEFT for the geometry witness and the member is reported as disputed.
    test('Case A: sundayScan=blank but parsed has time → the claim is disputed, not overwritten', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        assert.deepEqual(applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES), ['G. Miller']);
        assert.equal(entries[0].shifts[SUN_DATE], '06:00-14:00');
    });
    test('no line of the log quotes a cell: beside a name it can be the reason for an absence', () => {
        const [SUN, ...REST] = DATES;
        const week = (/** @type {string} */ sun, /** @type {string} */ sat) => Object.fromEntries([[SUN, sun], ...REST.map(d => [d, 'RD']), [DATES[6], sat]]);
        /** @type {string[]} */ const lines = [];
        const real = console.warn;
        console.warn = (...a) => lines.push(a.join(' '));
        try {
            const name = 'Q. Example';
            applySundayScanCorrections([{ memberName: name, shifts: week('UNKNOWN|SURGERY', blankCellMeaning(6, 'Sat')) }], { [name]: 'blank' }, true, DATES);
            applySundayScanCorrections([{ memberName: name, shifts: week('06:00-14:00', 'RD') }], { [name]: 'blank' }, true, DATES);
            applySundayScanCorrections([{ memberName: name, shifts: week('06:00-14:00', 'RD') }], { [name]: 'RDW 06:00-14:00' }, true, DATES);
            settleDisputedSundays([{ memberName: name, shifts: week('06:00-14:00', 'RD') }], [name], { ran: false, unmatched: [] }, DATES, { [name]: 'blank' });
        } finally { console.warn = real; }
        assert.equal(lines.length, 4, 'each still says what was done');
        for (const line of lines) assert.doesNotMatch(line, /surgery|06:00|unknown/i, `the log quoted the cell: ${line}`);
    });
    test('Case A: sundayScan=RD, and OFF — the rest code the CES and bilingual sheets print — trigger it too', () => {
        // Without OFF among the rest codes, a slid CES or bilingual week is taken at face value here.
        for (const off of ['RD', 'OFF', 'Off']) {
            const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
            assert.deepEqual(applySundayScanCorrections(entries, { 'G. Miller': off }, true, DATES), ['G. Miller'], off);
        }
    });
    test('Case B: sundayScan has RDW but parsed has plain time → adds RDW prefix', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        applySundayScanCorrections(entries, { 'G. Miller': 'RDW 06:00-14:00' }, true, DATES);
        assert.equal(entries[0].shifts[SUN_DATE], 'RDW|06:00-14:00');
    });
    test('Case B marks plain times alone: a Sunday that kept its RDW is not marked twice, and nothing else is marked', () => {
        for (const read of ['RDW|06:00-14:00', 'RD', 'AL', 'MEET 10:00-14:00', 'UNKNOWN|06:00-14:00 SC']) {
            const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: read } }];
            applySundayScanCorrections(entries, { 'G. Miller': 'RDW 06:00-14:00' }, true, DATES);
            assert.equal(entries[0].shifts[SUN_DATE], read);
        }
    });
    test('no change when the scan and parsed agree, with no Sunday column, or for a member not in sundayScan', () => {
        for (const [scan, hasSunday, why] of /** @type {[any, boolean, string][]} */ ([
            [{ 'G. Miller': '06:00-14:00' }, true, 'sundayScan and parsed agree (plain time)'],
            [{ 'G. Miller': 'blank' }, false, 'no Sunday column'],
            [{ 'L. Spexample': 'blank' }, true, 'member not in sundayScan'],
        ])) {
            const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
            applySundayScanCorrections(entries, scan, hasSunday, DATES);
            assert.equal(entries[0].shifts[SUN_DATE], '06:00-14:00', why);
        }
    });
    test('null sundayScan is handled gracefully', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        assert.doesNotThrow(() =>
            applySundayScanCorrections(entries, null, true, DATES),
        );
    });

    // ── Day-shift repair (the Sonnet-5 blank-Sunday left-shift) ──
    // Full-week entries: dates[0]=Sun … dates[6]=Sat.
    const fullWeek = (vals) => ({ memberName: 'G. Miller', shifts: Object.fromEntries(DATES.map((d, i) => [d, vals[i]])) });
    // The empty trailing slot as it arrives since v22.25: the "no Saturday cell was read" question.
    const EMPTY_SAT = blankCellMeaning(6, 'Saturday');

    test('Case A day-shift: scan=blank, Sun has a value, Sat empty → RIGHT-shift the whole week', () => {
        // AI dropped the blank Sunday and shifted everything one day LEFT:
        //   parsed = [Sun=Mon's, Mon=Tue's, Tue=Wed's, …, Fri=Sat's, Sat=(empty)]
        const entries = [fullWeek(['06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', 'RD', 'AL', EMPTY_SAT])];
        applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES);
        const s = entries[0].shifts;
        assert.equal(s[DATES[0]], 'RD',           'Sunday → RD (the blank)');
        assert.equal(s[DATES[1]], '06:00-14:00',  'Monday takes the value the AI mis-placed in Sunday');
        assert.equal(s[DATES[2]], '07:00-15:00',  'Tuesday ← old Monday');
        assert.equal(s[DATES[3]], 'RD',           'Wednesday ← old Tuesday');
        assert.equal(s[DATES[4]], '08:00-16:00',  'Thursday ← old Wednesday');
        assert.equal(s[DATES[5]], 'RD',           'Friday ← old Thursday');
        assert.equal(s[DATES[6]], 'AL',           'Saturday ← old Friday (the value that had been pushed to Fri)');
    });

    test('its log line names the member, so it never quotes the text of a cell nobody could read', () => {
        const lines = /** @type {string[]} */ ([]);
        const real = console.warn;
        console.warn = (...a) => lines.push(a.join(' '));
        try {
            for (const sat of ['RD', EMPTY_SAT]) {
                applySundayScanCorrections([fullWeek(['UNKNOWN|COMPASSIONATE', 'RD', 'RD', 'RD', 'RD', 'RD', sat])], { 'G. Miller': 'blank' }, true, DATES);
            }
            applySundayScanCorrections([fullWeek(['06:00-14:00', 'RD', 'RD', 'RD', 'RD', 'RD', 'RD'])],
                { 'G. Miller': 'RDW 06:00-14:00 compassionate' }, true, DATES);
        } finally { console.warn = real; }
        assert.equal(lines.length, 3, 'each still says what was done');
        for (const line of lines) assert.doesNotMatch(line, /compassionate/i, `the log quoted the cell: ${line}`);
    });
    test('Case A but Saturday OCCUPIED → cannot cleanly reverse; nothing is rewritten, the member is disputed', () => {
        // Setting Sunday to RD here (as this did until the v24.28 review) erased the one claim the
        // geometry witness could refuse, and left Mon–Fri a day out as pre-ticked changes.
        const entries = [fullWeek(['06:00-14:00', '07:00-15:00', 'RD', 'RD', 'RD', 'RD', '09:00-17:00'])];
        const disputed = applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES);
        const s = entries[0].shifts;
        assert.deepEqual(disputed, ['G. Miller']);
        assert.equal(s[DATES[0]], '06:00-14:00',  'the Sunday claim is left for the witness');
        assert.equal(s[DATES[1]], '07:00-15:00',  'Mon–Sat left as-is (no unsafe shift)');
        assert.equal(s[DATES[6]], '09:00-17:00',  'occupied Saturday preserved');
    });

    test('correctly-read blank Sunday (parsed Sun already RD) is untouched — no false shift', () => {
        const entries = [fullWeek(['RD', '06:00-14:00', '07:00-15:00', 'RD', 'RD', 'RD', 'RD'])];
        applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES);
        const s = entries[0].shifts;
        assert.equal(s[DATES[1]], '06:00-14:00', 'Monday unchanged');
        assert.equal(s[DATES[2]], '07:00-15:00', 'Tuesday unchanged');
    });

    test('day-shift where the leaked value is AL/SPARE (not a time) is still repaired', () => {
        const entries = [fullWeek(['SPARE', '06:00-14:00', 'RD', 'RD', 'RD', 'RD', EMPTY_SAT])];
        applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES);
        const s = entries[0].shifts;
        assert.equal(s[DATES[0]], 'RD',          'Sunday → RD');
        assert.equal(s[DATES[1]], 'SPARE',       'Monday ← the SPARE the AI mis-placed in Sunday');
        assert.equal(s[DATES[2]], '06:00-14:00', 'Tuesday ← old Monday');
    });

    test('a PRINTED rest Saturday (RD, or NA since v25.38) is not the empty slot — disputed, never shifted (6 Nov 2026 review)', () => {
        // A correctly read week: worked Sunday, Saturday printed NA (read as RD), and a scan that
        // wrongly calls the Sunday blank. Counted as empty, the row was right-shifted a day and
        // nothing said so; the witness could not see it, because every claim then sat in a filled cell.
        for (const printed of ['RD', 'NA']) {
            const sat = printed === 'NA' ? normaliseShift('NA') : printed;
            assert.equal(sat, 'RD', 'premise: NA reads as a rest day');
            const entries = [fullWeek(['07:55-15:55', '06:00-14:00', '06:00-14:00', 'RD', '06:00-14:00', '06:00-14:00', sat])];
            const disputed = applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES);
            assert.deepEqual(disputed, ['G. Miller'], `${printed}: left for the witness and the review`);
            assert.equal(entries[0].shifts[DATES[0]], '07:55-15:55', `${printed}: the week is not moved`);
            assert.equal(entries[0].shifts[DATES[1]], '06:00-14:00');
        }
    });

    // ── Its early returns, and the settle step's choice of rows (mutation audit, Dec 2026) ──
    // Each could be deleted with every suite green: the cases above asserted the cells, and a row that is
    // left as it was but REPORTED as disputed looks the same there. Being disputed is not harmless — the
    // settle step sends a disputed Sunday to review — so these assert the list too.
    const LEFT_SHIFTED = ['06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', 'RD', 'AL', EMPTY_SAT];

    test('no Sunday column: a left-shift signature is neither moved nor disputed — there is no Sunday to anchor on', () => {
        const entries = [fullWeek(LEFT_SHIFTED)];
        assert.deepEqual(applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, false, DATES), []);
        assert.deepEqual(DATES.map(d => entries[0].shifts[d]), LEFT_SHIFTED, 'the week was moved with no Sunday column');
    });

    test('fewer than seven dates: no repair and no dispute — the shift needs the whole week', () => {
        const six = DATES.slice(0, 6);
        const entries = [{ memberName: 'G. Miller', shifts: Object.fromEntries(six.map((d, i) => [d, LEFT_SHIFTED[i]])) }];
        assert.deepEqual(applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, six), []);
        assert.deepEqual(six.map(d => entries[0].shifts[d]), LEFT_SHIFTED.slice(0, 6));
    });

    test('settleDisputedSundays sends ONLY the disputed members\' Sundays to review — a colleague\'s worked Sunday stands', () => {
        const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
        const disputedRow = fullWeek(['06:00-14:00', '07:00-15:00', 'RD', 'RD', 'RD', 'RD', '09:00-17:00']);
        const colleague = { memberName: 'L. Spexample', shifts: Object.fromEntries(DATES.map((d, i) => [d, i === 0 ? '10:00-18:00' : 'RD'])) };
        quiet(() => settleDisputedSundays([disputedRow, colleague], ['G. Miller'], { ran: false }, DATES, { 'G. Miller': 'blank' }));
        assert.match(disputedRow.shifts[DATES[0]], /^UNKNOWN\|06:00-14:00 was read for Sunday/, 'premise: the disputed Sunday goes to review');
        assert.equal(colleague.shifts[DATES[0]], '10:00-18:00', 'a member nobody disputed lost their worked Sunday to the review');
    });

    test('settleDisputedSundays with no list of disputes changes nothing, and does not throw', () => {
        const entries = [fullWeek(['06:00-14:00', '07:00-15:00', 'RD', 'RD', 'RD', 'RD', '09:00-17:00'])];
        for (const none of [null, undefined, []]) {
            assert.doesNotThrow(() => settleDisputedSundays(entries, /** @type {any} */ (none), { ran: false }, DATES));
            assert.equal(entries[0].shifts[DATES[0]], '06:00-14:00', `${none}: a Sunday was sent to review with nothing disputed`);
        }
    });
});

// ── Case A on the blank contract the model has used since v22.25 ─────────────────────────────
// The fixtures above hand the repair a Saturday of 'RD', the model's EMPTY trailing slot before
// v22.25. Since then it reports that slot as "BLANK", and buildSafeEntries turns a blank Saturday into
// the "no Saturday cell was read" question — so the clean-repair test (`Saturday === 'RD'`) never
// matched a real left-shift again, and every one took the partial branch. These drive the real
// sequence the handler runs, from the model's own shape.
describe('Case A — a left-shifted row whose empty Saturday arrives as BLANK', () => {
    const DATES = buildWeekDates('2026-10-03');
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const quiet = fn => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
    const read = row => quiet(() => buildSafeEntries([{ memberName: 'X. Test', ...row }], HEADERS, DATES));
    // Real week: Sunday blank, then 06-14 · 07-15 · RD · 08-16 · AL · 09-17 (Mon → Sat).
    const DRIFTED = { Sun: '06:00-14:00', Mon: '07:00-15:00', Tue: 'RD', Wed: '08:00-16:00', Thu: 'AL', Fri: '09:00-17:00', Sat: 'BLANK' };
    const TRUE_WEEK = ['RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', 'AL', '09:00-17:00'];
    const week = e => DATES.map(d => e.shifts[d]);
    const grid = occ => ({ available: true, rows: [{ name: 'X Test', cells: occ.map(o => (o ? 'x' : '')), occupancy: occ }] });

    test('the BLANK Saturday is the empty trailing slot — the clean right-shift fires', () => {
        const safe = read(DRIFTED);
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        assert.deepEqual(week(safe[0]), TRUE_WEEK);
        assert.deepEqual(disputed, [], 'a repaired row is not disputed');
    });

    test('and the repaired week then passes the PDF grid with nothing refused', () => {
        const safe = read(DRIFTED);
        quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        const st = quiet(() => applyGeometryWitness(safe, grid([false, true, true, true, true, true, true]), DATES));
        assert.deepEqual(st.refused, []);
        assert.deepEqual(week(safe[0]), TRUE_WEEK);
    });

    test('an occupied Saturday leaves the Sunday claim for the witness, which refuses the row', () => {
        const safe = read({ ...DRIFTED, Sat: '10:00-18:00' });
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        assert.deepEqual(disputed, ['X. Test']);
        const st = quiet(() => applyGeometryWitness(safe, grid([false, true, true, true, true, true, true]), DATES));
        assert.deepEqual(st.refused.map(r => r.memberName), ['X. Test'],
            'the refusal is what unticks the whole row on the review — overwriting Sunday first made it impossible');
        const refusal = safe[0].shifts[DATES[0]];
        quiet(() => settleDisputedSundays(safe, disputed, st, DATES));
        assert.match(refusal, /^UNKNOWN\|06:00-14:00 was read here/);
        assert.equal(safe[0].shifts[DATES[0]], refusal, 'the review shows the grid\'s own reason, not a second one wrapped round it');
    });

    test('with no witness, a disputed Sunday goes to review rather than being written either way', () => {
        const safe = read({ ...DRIFTED, Sat: '10:00-18:00' });
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        const st = applyGeometryWitness(safe, { available: false, rows: [] }, DATES);
        quiet(() => settleDisputedSundays(safe, disputed, st, DATES));
        assert.match(safe[0].shifts[DATES[0]], /^UNKNOWN\|06:00-14:00 was read/);
        assert.equal(safe[0].shifts[DATES[1]], '07:00-15:00', 'nothing else is touched');
    });

    // THE GRID RAN, BUT NEVER FOUND THIS ROW (test audit, 22 Dec 2026). "The witness ran" is a fact about the sheet, not
    // about this member: a row the grid could not match was looked at by nobody, so its disputed Sunday is a question
    // exactly as it is with no witness at all. Dropping the `unmatched` test let the row read stand — a worked Sunday the
    // scan saw as empty, written unasked — and every test here stayed green (proved with scripts/mutate.mjs).
    // @guards import-disputed-sunday-unmatched
    test('the grid ran but could not find THIS row: nobody looked at its Sunday, so it goes to review', () => {
        const safe = read({ ...DRIFTED, Sat: '10:00-18:00' });
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        const elsewhere = { available: true, rows: [{ name: 'Y Other', cells: Array(7).fill('x'), occupancy: Array(7).fill(true) }] };
        const st = quiet(() => applyGeometryWitness(safe, elsewhere, DATES));
        assert.equal(st.ran, true, 'premise: the witness ran');
        assert.deepEqual(st.unmatched, ['X. Test'], 'premise: and did not find this member\'s row');
        quiet(() => settleDisputedSundays(safe, disputed, st, DATES, { 'X. Test': 'BLANK' }));
        assert.match(safe[0].shifts[DATES[0]], /^UNKNOWN\|06:00-14:00 was read for Sunday/);
        assert.equal(safe[0].shifts[DATES[1]], '07:00-15:00', 'nothing else is touched');
    });

    test('when the grid shows the Sunday cell OCCUPIED, the row read stands — the physical fact wins', () => {
        const safe = read({ ...DRIFTED, Sat: '10:00-18:00' });
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        const st = quiet(() => applyGeometryWitness(safe, grid([true, true, true, true, true, true, true]), DATES));
        quiet(() => settleDisputedSundays(safe, disputed, st, DATES, { 'X. Test': 'BLANK' }));
        assert.equal(safe[0].shifts[DATES[0]], '06:00-14:00');
    });

    // R-A1 (re-review). The occupancy exemption above holds only when the scan saw a LITERALLY empty
    // cell: then the grid contradicts the scan and the row read wins. A printed rest code (NS, NA,
    // RD) is ink in the cell, so the grid's "occupied" AGREES with the scan and says nothing for the
    // worked shift the row read put there. A scan's dash is no "saw nothing" either: the grid reads a
    // lone dash as EMPTY (Nov 2026), so beside an occupied cell the two readings disagree — a question.
    for (const code of ['NS', 'NA', 'N.A.', 'RD', '-', '–']) {
        test(`a Sunday printed ${code}, grid occupied, row read a shift → a review question, not a worked Sunday`, () => {
            const safe = read({ ...DRIFTED, Sat: '10:00-18:00' });
            const scan = { 'X. Test': code };
            const disputed = quiet(() => applySundayScanCorrections(safe, scan, true, DATES));
            assert.deepEqual(disputed, ['X. Test'], `scan "${code}" is a rest code the row read disputes`);
            const st = quiet(() => applyGeometryWitness(safe, grid([true, true, true, true, true, true, true]), DATES));
            quiet(() => settleDisputedSundays(safe, disputed, st, DATES, scan));
            assert.match(safe[0].shifts[DATES[0]], /^UNKNOWN\|06:00-14:00 was read for Sunday/);
        });
    }

    // Whole-app review, Nov 2026. The column cross-check runs FIRST and files its two-way pick
    // under the day it flagged. A column scan copied from the row read everywhere but an honest
    // Sunday flags only the Sunday — so the clean repair then moved that question to Monday while
    // its pick stayed on a Sunday that had become RD, and the Monday row offered nothing to choose.
    test('a Sunday the cross-check flagged keeps its pick when the repair moves it to Monday', () => {
        const safe = read(DRIFTED);
        const colScan = Object.fromEntries(HEADERS.map(h => [h, { 'X. Test': h === 'Sun' ? 'BLANK' : DRIFTED[h] }]));
        const stats = quiet(() => applyColumnScanCrossCheck(safe, colScan, HEADERS, DATES));
        assert.match(safe[0].shifts[DATES[0]], /^UNKNOWN\|06:00-14:00 or Rest day\?/, 'premise: the cross-check flagged Sunday alone');
        assert.deepEqual(Object.keys(stats.choices), [`X. Test|${DATES[0]}`], 'premise: one pick, filed under Sunday');
        quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES, stats.choices));
        assert.equal(safe[0].shifts[DATES[0]], 'RD');
        assert.match(safe[0].shifts[DATES[1]], /^UNKNOWN\|06:00-14:00 or Rest day\?/, 'the question moved to Monday');
        assert.deepEqual(stats.choices[`X. Test|${DATES[1]}`], ['06:00-14:00', 'RD'], 'and its pick went with it');
        assert.equal(stats.choices[`X. Test|${DATES[0]}`], undefined, 'nothing is left pointing at the Sunday');
    });

    test('a moved row takes every pick one day right, and the old Saturday\'s falls off with it', () => {
        const safe = read(DRIFTED);
        const choices = { [`X. Test|${DATES[2]}`]: ['a', 'b'], [`X. Test|${DATES[6]}`]: ['y', 'z'], [`Other|${DATES[2]}`]: ['k', 'l'] };
        quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES, choices));
        assert.deepEqual(choices, { [`X. Test|${DATES[3]}`]: ['a', 'b'], [`Other|${DATES[2]}`]: ['k', 'l'] },
            'Tuesday\'s pick is Wednesday\'s now; another member\'s is untouched');
    });

    test('a printed OFF Sunday is a rest day, not a claim — a correct week is never shifted', () => {
        // OFF ≡ RD everywhere else in the import (the CES and bilingual rosters print it).
        const safe = read({ Sun: 'OFF', Mon: '06:00-14:00', Tue: '06:00-14:00', Wed: 'RD', Thu: '07:00-15:00', Fri: '07:00-15:00', Sat: 'RD' });
        const before = week(safe[0]);
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        assert.deepEqual(week(safe[0]), before);
        assert.deepEqual(disputed, []);
    });

    test('an empty trailing Saturday the row read wrote as "-" is the empty slot too', () => {
        // One list of empty words for every read (import-server-1), so the drift signature does not
        // depend on which of them the model chose for the cell it ran out of.
        const safe = read({ ...DRIFTED, Sat: '-' });
        quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        assert.deepEqual(week(safe[0]), TRUE_WEEK);
    });
});

// ── A ROW READ THAT WAS RIGHT IS NEVER MOVED (import-server-1, whole-app fix, Nov 2026) ─────────
// The clean right-shift fires when the Sunday scan saw an empty cell and the Sunday slot holds
// anything but a rest day. Two things put something there that the row read never claimed: the
// cross-check's own question, when the COLUMN scan misread an empty Sunday as a shift; and an empty
// Sunday the row read wrote as "-" or "EMPTY", words only the two scans counted as empty. Either way
// a correctly read week with an empty Saturday moved a day right, and Save wrote it a day late —
// measured over 16,384 synthetic weeks, 4,092 of 372,736 single wrong scan cells did that, 924 of
// them with the PDF grid watching. These drive the handler's own sequence from the model's shape.
describe('a correctly read week is never moved by the Sunday repair', () => {
    const DATES = buildWeekDates('2026-11-14');
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const quiet = fn => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
    /** Printed: Sunday and Saturday EMPTY, four worked days and a printed RD Wednesday. */
    const ROW = { Sun: 'BLANK', Mon: '06:00-14:00', Tue: '07:00-15:00', Wed: 'RD', Thu: '08:00-16:00', Fri: '09:00-17:00', Sat: 'BLANK' };
    const AS_PRINTED = ['RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', blankCellMeaning(6, 'Saturday')];
    /** buildSafeEntries → cross-check → Sunday repair, in index.js's order, with its picks passed. */
    const run = (row, colSunday = 'BLANK') => quiet(() => {
        const safe = buildSafeEntries([{ memberName: 'X. Test', ...row }], HEADERS, DATES);
        const columnScan = Object.fromEntries(HEADERS.map(h => [h, { 'X. Test': h === 'Sun' ? colSunday : ROW[h] }]));
        const { choices } = applyColumnScanCrossCheck(safe, columnScan, HEADERS, DATES);
        const disputed = applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES, choices);
        return { week: DATES.map(d => safe[0].shifts[d]), choices, disputed };
    });

    test('control: three reads that agree leave the week exactly as printed', () => {
        assert.deepEqual(run(ROW).week, AS_PRINTED);
    });

    test('the COLUMN scan misread the empty Sunday as a shift: asked on the Sunday, the week not moved', () => {
        const { week, choices, disputed } = run(ROW, '10:00-18:00');
        assert.match(week[0], /^UNKNOWN\|Rest day or 10:00-18:00\? \(PDF unclear\)$/, 'asked, on the day it is about');
        assert.deepEqual(week.slice(1), AS_PRINTED.slice(1), 'Monday to Saturday on their own days, not a day late');
        assert.deepEqual(choices[`X. Test|${DATES[0]}`], ['RD', '10:00-18:00'], 'and the pick stays with its question');
        assert.deepEqual(disputed, [], 'the row read made no Sunday claim to dispute');
    });

    for (const word of ['-', 'EMPTY', 'empty', ' - ']) {
        test(`the row read wrote the empty Sunday as ${JSON.stringify(word)}: it is the empty cell it says`, () => {
            assert.deepEqual(run({ ...ROW, Sun: word }).week, AS_PRINTED);
        });
    }

    test('the words for an empty cell are one list for every read', () => {
        // A lone en or em dash is the hyphen a word processor made of it (review, Nov 2026): the
        // vocabulary's "only a dash", which the row read took for an unreadable value.
        for (const w of ['', 'BLANK', 'blank', 'EMPTY', '-', ' - ', '–', ' — ', undefined, null]) {
            assert.equal(isBlankReading(w), true, `${JSON.stringify(w)} is an empty cell to the row read`);
            if (w !== undefined && w !== null) assert.equal(normaliseScanValue(w), 'RD', `${JSON.stringify(w)} is one to the column scan`);
        }
        for (const w of ['RD', 'OFF', '--', '–-', 'AL', '06:00-14:00']) assert.equal(isBlankReading(w), false, `${w} is printed text`);
    });
});

// ── THE FAILURE THE THREE CHANNELS CANNOT SEE ───────────────────────────────────────────────
// The row read, `sundayScan` and `columnScan` all come from ONE model call looking at ONE PDF.
// They are not independent evidence. When the model visually collapses the blank Sunday cell and
// repeats that positional mistake in all three, every server-side check AGREES with the wrong
// answer and the shifted week survives untouched.
//
// This block does not assert that the server repairs the shift — it CANNOT, and that is the
// finding. What it pins is that the server does not pretend otherwise, and that it leaves the
// evidence the CLIENT's circuit breaker needs intact.
//
// WHAT v22.19 CHANGED. v22.16 added `flagUnmarkedSundayTimes`, on the premise that a genuinely
// worked Sunday carries an RDW marker on the paper roster. **Three real rosters disproved it**: 21
// worked Sundays across the CEA, Supervisor and Dispatch sheets, not one marked. RDW means a REST
// DAY being worked; Sunday is uncontracted, so its work is inherently overtime and the sheet never
// labels it. The rule is gone. Two things about how this file failed to catch that are worth keeping:
//   · **Its `columnScan` fixture was the wrong shape.** Production indexes `columnScan[day][member]`;
//     the fixture was `{member: {day: …}}`, so `columnScan['Sun']` was undefined and the test named
//     "all three channels agreeing" was exercising two. `colScanOf` builds it now, so a third shape
//     cannot appear.
//   · **The removed rule DISARMED the circuit breaker it was written to serve.** `detectShiftedRow`
//     ignores UNKNOWN cells, and on a left-shifted row the Sunday cell holds Monday's real value —
//     a MATCH at offset +1, the single strongest piece of drift evidence in the row. Flagging it to
//     UNKNOWN deleted exactly that. The last test here is the end-to-end proof.

describe('a consistently shifted read — all three channels agreeing on the same wrong alignment', () => {
    const DATES = [
        '2026-03-29', '2026-03-30', '2026-03-31',
        '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ];
    const [SUN, MON, TUE, WED, THU, FRI, SAT] = DATES;
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    /** The real week: blank Sunday, worked Mon–Fri, rest Saturday. */
    const TRUE_WEEK = { Sun: '', Mon: '06:00-14:00', Tue: '07:00-15:00', Wed: '14:00-22:00',
                        Thu: '06:00-14:00', Fri: '07:00-15:00', Sat: 'RD' };
    /** What the model returns when it drops the blank Sunday: everything one day left. */
    const SHIFTED = { Sun: '06:00-14:00', Mon: '07:00-15:00', Tue: '14:00-22:00',
                      Wed: '06:00-14:00', Thu: '07:00-15:00', Fri: 'RD', Sat: 'RD' };

    /**
     * A columnScan in the shape production actually reads: DAY first, then member.
     * Built from the same week object the row read uses, because that is what a model reusing its
     * own interpretation produces — which is the whole point of the fixture.
     */
    const colScanOf = (/** @type {Record<string, any>} */ ...weeksByMember) => {
        const out = {};
        for (const day of HEADERS) {
            out[day] = {};
            for (const [member, week] of weeksByMember) out[day][member] = week[day];
        }
        return out;
    };

    function pipeline(rowRead, sundayScan, columnScan, member = 'G. Miller') {
        const entries = buildSafeEntries([{ memberName: member, ...rowRead }], HEADERS, DATES);
        applyColumnScanCrossCheck(entries, columnScan, HEADERS, DATES);
        applySundayScanCorrections(entries, sundayScan, true, DATES);
        return entries[0].shifts;
    }

    test('the columnScan fixture is the shape production reads — day first, then member', () => {
        // Pinned because the wrong shape does not fail: it silently supplies no evidence, and every
        // assertion in this block still passes while testing one channel fewer than it claims.
        const cs = colScanOf(['G. Miller', SHIFTED]);
        assert.deepEqual(Object.keys(cs), HEADERS, 'top level is the DAY');
        assert.equal(cs.Sun['G. Miller'], '06:00-14:00', 'second level is the member');
    });

    test('the server cannot repair it — every channel says the same wrong thing', () => {
        const shifts = pipeline(SHIFTED, { 'G. Miller': '06:00-14:00' }, colScanOf(['G. Miller', SHIFTED]));
        assert.equal(shifts[MON], '07:00-15:00',
            'Monday still carries Tuesday\'s shift — with all three channels agreeing there is '
            + 'nothing server-side to disagree with');
        assert.equal(shifts[TUE], '14:00-22:00');
    });

    test('the shifted Sunday SURVIVES as a plain time — it is the drift evidence, not a defect', () => {
        // v22.16 turned this into UNKNOWN, which disarmed the breaker (the header's second point): on a
        // left-shifted row this cell holds MONDAY's real value, the strongest signal `detectShiftedRow` has.
        const shifts = pipeline(SHIFTED, { 'G. Miller': '06:00-14:00' }, colScanOf(['G. Miller', SHIFTED]));
        assert.equal(shifts[SUN], '06:00-14:00', 'passed through, not flagged');
    });

    test('a CORRECT read of the same week is untouched', () => {
        const shifts = pipeline(TRUE_WEEK, { 'G. Miller': 'blank' }, colScanOf(['G. Miller', TRUE_WEEK]));
        assert.equal(shifts[SUN], 'RD', 'a blank Sunday is the sheet saying "not working"');
        assert.equal(shifts[MON], '06:00-14:00');
        assert.equal(shifts[WED], '14:00-22:00');
        assert.equal(shifts[SAT], 'RD');
    });

    // ── THE REAL ROSTERS (v22.19) ───────────────────────────────────────────────────────────────

    test('a genuinely worked Sunday with NO RDW marker saves as an ordinary worked Sunday', () => {
        // Twelve of these on the CEA sheet alone — J. Haexample 10:30-19:00, M. Okexample 11:25-23:25,
        // M. Roexample 07:15-15:45 … none marked. v22.16 would have sent every one to review.
        for (const t of ['10:30-19:00', '11:25-23:25', '07:15-15:45', '14:30-23:25']) {
            const week = { ...TRUE_WEEK, Sun: t };
            const shifts = pipeline(week, { 'G. Miller': t }, colScanOf(['G. Miller', week]));
            assert.equal(shifts[SUN], t, `${t} is a valid worked Sunday and must reach the roster`);
        }
    });

    test('an RDW marker is still honoured wherever it appears', () => {
        // All 10 real RDW markers are Mon–Sat, which is what RDW MEANS — a rest day being worked.
        const week = { ...TRUE_WEEK, Mon: 'RDW 06:20-18:20' };
        const shifts = pipeline(week, { 'G. Miller': 'blank' }, colScanOf(['G. Miller', week]));
        assert.equal(shifts[MON], 'RDW|06:20-18:20');
    });

    test('a scan-confirmed Sunday RDW is still rewritten by Case B', () => {
        const week = { ...TRUE_WEEK, Sun: '06:00-14:00' };
        const shifts = pipeline(week, { 'G. Miller': 'RDW 06:00-14:00' }, colScanOf(['G. Miller', week]));
        assert.equal(shifts[SUN], 'RDW|06:00-14:00', 'positive evidence still wins');
    });

    // ── MISSING CELLS: SUNDAY IS THE ONLY ONE WITH A DEFAULT (v22.19) ───────────────────────────

    test('a missing SUNDAY is a rest day; a missing Mon–Sat is not', () => {
        const entries = buildSafeEntries([{ memberName: 'G. Miller', Mon: '06:00-14:00', Sat: 'RD' }],
            HEADERS, DATES);
        const sh = entries[0].shifts;
        assert.equal(sh[SUN], 'RD', 'the uncontracted column — a blank there is an answer');
        assert.equal(sh[MON], '06:00-14:00');
        assert.equal(sh[SAT], 'RD');
        for (const [label, d] of [['Tuesday', TUE], ['Wednesday', WED], ['Thursday', THU], ['Friday', FRI]]) {
            assert.match(sh[d], /^UNKNOWN\|/, `a missing ${label} must not be invented as a rest day`);
            assert.match(sh[d], new RegExp(label), 'and the sentinel must name the day to check');
        }
    });

    test('a Mon–Sat-only roster does NOT give every member an unreadable Sunday', () => {
        // A roster with no Sunday column is a FORMAT — `hasSundayColumn` in index.js exists for it —
        // and flagging index 0 there would put ~44 unreadable rows in front of an admin on every
        // upload, for a day the sheet does not claim to cover. A blank Sunday cell and an absent Sunday
        // column have the same honest answer: not rostered on Sunday.
        const monSat = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const entries = buildSafeEntries([{ memberName: 'G. Miller', Mon: 'RD' }], monSat, DATES);
        assert.equal(entries[0].shifts[SUN], 'RD');
    });

    test('but a missing WEEKDAY column still floods, because that is a broken read', () => {
        // The asymmetry, stated so nobody "fixes" it into symmetry: a roster that does not show
        // Tuesday is not a format, it is a parse that went wrong, and every row being flagged is
        // the correct amount of noise for that.
        const noTue = ['Sun', 'Mon', 'Wed', 'Thu', 'Fri', 'Sat'];
        const entries = buildSafeEntries([{ memberName: 'G. Miller', Mon: 'RD' }], noTue, DATES);
        assert.match(entries[0].shifts[TUE], /^UNKNOWN\|/);
        assert.match(entries[0].shifts[TUE], /Tuesday/);
    });

    // ── THE END-TO-END PROOF: the evidence reaches the client's circuit breaker ─────────────────

    test('THE REGRESSION: flagging the Sunday would have disarmed the circuit breaker', () => {
        // Three members, all left-shifted — the batch signature `assessRosterAlignment` refuses on.
        // Each row still carries SEVEN readable cells, because `detectShiftedRow` scores only cells
        // that are not UNKNOWN and needs >= 5 of 7 at +/-1. Each week is the member's OWN base week
        // read one day left, and the breaker is RUN on what the server hands over (test audit, 7 Nov
        // 2026): a made-up week could never trip it, so the test claimed the breaker and never called it.
        const members = ['G. Miller', 'S. Siexample', 'M. Roexample'];
        const leftRead = Object.fromEntries(members.map(name => {
            const member = teamMembers.find(m => m.name === name);
            return [name, Object.fromEntries(HEADERS.map((h, i) => {
                const next = new Date(DATES[i] + 'T12:00:00'); next.setDate(next.getDate() + 1);
                return [h, getBaseShift(member, next)];
            }))];
        }));
        const cs = colScanOf(...members.map(m => [m, leftRead[m]]));
        const entries = buildSafeEntries(members.map(memberName => ({ memberName, ...leftRead[memberName] })),
            HEADERS, DATES);
        applyColumnScanCrossCheck(entries, cs, HEADERS, DATES);
        applySundayScanCorrections(entries, Object.fromEntries(members.map(m => [m, leftRead[m].Sun])),
            true, DATES);
        for (const e of entries) {
            const unknowns = DATES.filter(d => String(e.shifts[d]).startsWith('UNKNOWN|'));
            assert.deepEqual(unknowns, [],
                `${e.memberName}: every cell must reach the client readable — an UNKNOWN here is a `
                + 'cell the alignment detector scores as no-signal, and on a shifted row the Sunday '
                + 'is the strongest signal there is');
            assert.equal(e.shifts[SUN], leftRead[e.memberName].Sun, 'Monday\'s value, sitting in Sunday');
        }
        const verdict = assessRosterAlignment({ parsed: entries, dates: DATES });
        assert.deepEqual(verdict.suspects.sort(), [...members].sort(), 'each shifted row is seen');
        assert.equal(verdict.blocked, true, 'three members a day out the same way must stop the save');
        assert.equal(verdict.direction, 'left');
    });
});

describe('isPayCutoffDay', () => {
    // The 28-day cycle: first payday 13 Feb 2026 → cut-off Sat 7 Feb; then 13 Mar → 7 Mar, 10 Apr → 4 Apr,
    // and on from 4 Apr to 2 May and 30 May (the 5 Jun payday).
    test('the cut-off Saturdays of the 28-day cycle, and the days beside them', () => {
        for (const [y, m, d, want, why] of /** @type {[number, number, number, boolean, string][]} */ ([
            [2026, 1, 7, true, 'Feb 7 2026 is a cutoff day'],
            [2026, 2, 7, true, 'Mar 7 2026 is a cutoff day'],
            [2026, 3, 4, true, 'Apr 4 2026 is a cutoff day'],
            [2026, 1, 8, false, 'Feb 8 2026 (Sunday after cutoff) is not a cutoff day'],
            [2026, 1, 6, false, 'Feb 6 2026 (Friday before cutoff) is not a cutoff day'],
            [2026, 0, 1, false, 'Jan 1 2026 (before first payday) is not a cutoff day'],
            [2026, 4, 2, true, 'May 2 2026 is a cutoff day'],
            [2026, 4, 30, true, 'May 30 2026 is a cutoff day'],
            [2026, 4, 29, false, 'May 29 2026 (Friday before cutoff) is not a cutoff day'],
        ])) assert.equal(isPayCutoffDay(new Date(y, m, d)), want, why);
    });
});

// ── nameToEmail ───────────────────────────────────────────────────────────────

describe('nameToEmail', () => {
    test('initial.surname at the roster domain, hyphens and dots dropped', () => {
        for (const [name, want] of [['G. Miller', 'g.miller@myb-roster.local'], ['N. Tuexample', 'n.tuexample@myb-roster.local'],
            ['C. Frexample-Chexample', 'c.frexamplechexample@myb-roster.local'], ['F. Moexample', 'f.moexample@myb-roster.local']]) {
            assert.equal(nameToEmail(name), want, name);
        }
    });
});

// ── nameToPassword ────────────────────────────────────────────────────────────

describe('nameToPassword', () => {
    test('the surname, hyphen removed, padded to six by repeating itself', () => {
        for (const [name, want, why] of [['G. Miller', 'miller', 'G. Miller → miller'],
            ['N. Exam', 'examex', 'short surname padded to 6 chars: N. Exam → examex'],
            ['C. Example-Sample', 'examplesample', 'long surname unchanged: C. Example-Sample'],
            ['R. Sample-Example', 'sampleexample', 'hyphen removed from surname']]) {
            assert.equal(nameToPassword(name), want, why);
        }
    });
    test('result always ≥ 6 chars', () => {
        // "Li" would be 2 chars — padded
        const pw = nameToPassword('A. Li');
        assert.ok(pw.length >= 6, `expected ≥6 chars, got "${pw}"`);
    });
});

// ── isPayCutoffDay vs isCutoffDate cross-check ────────────────────────────────
// Guards against the two implementations silently drifting out of sync.
// isPayCutoffDay() uses UTC arithmetic (Cloud Run timezone-safe);
// isCutoffDate() derives from getPaydaysAndCutoffs() via a Set lookup.

describe('isPayCutoffDay agrees with isCutoffDate over every year the app navigates', () => {
    test(`every date ${CONFIG.MIN_YEAR}–${CONFIG.MAX_YEAR} agrees`, () => {
        const mismatches = [];
        for (let year = CONFIG.MIN_YEAR; year <= CONFIG.MAX_YEAR; year++) {
            for (let d = new Date(year, 0, 1); d.getFullYear() === year; d = new Date(year, d.getMonth(), d.getDate() + 1)) {
                const fromHelper = isPayCutoffDay(d);
                const fromRoster = isCutoffDate(d);
                if (fromHelper !== fromRoster) {
                    const iso = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    mismatches.push(`${iso}: isPayCutoffDay=${fromHelper} isCutoffDate=${fromRoster}`);
                }
            }
        }
        assert.ok(CONFIG.MAX_YEAR > CONFIG.MIN_YEAR, 'premise: the year range is read');
        assert.deepEqual(mismatches, [], `Implementations disagree on ${mismatches.length} date(s):\n${mismatches.join('\n')}`);
    });
});

// ── parseStrictIsoDate ──────────────────────────────────────────────────────────
describe('parseStrictIsoDate', () => {
    test('accepts a real date and returns UTC-noon', () => {
        const d = parseStrictIsoDate('2026-04-11');
        assert.ok(d instanceof Date);
        assert.equal(d.getUTCFullYear(), 2026);
        assert.equal(d.getUTCMonth() + 1, 4);
        assert.equal(d.getUTCDate(), 11);
        assert.equal(d.getUTCHours(), 12);
    });
    test('rejects a bad format, a JS-normalised impossible date and a non-string; accepts a valid leap day', () => {
        for (const bad of ['2026/04/11', '11-04-2026', '2026-4-11', 'x', '', '2026-04-11T00:00',
            '2026-02-30',   // would normalise to 2026-03-02
            '2025-02-29',   // 2025 not a leap year
            '2026-13-01', '2026-00-10', null, 20260411])
            assert.equal(parseStrictIsoDate(/** @type {any} */ (bad)), null, String(bad));
        assert.ok(parseStrictIsoDate('2028-02-29') instanceof Date, 'a valid leap day');
    });
});

// ── setupRosterAuth pure decision helpers (B4) ────────────────────────────────
// The handler itself is auth-endpoints.test.mjs's; these are the
// pure decision functions it delegates to, so the B4 logic is covered here.

describe('parseSetupActionFlags', () => {
    /** The two flags alone — `confirmUids` has its own test below. @param {any} b @param {any} raw */
    const flags = (b, raw) => {
        const { removeOrphans, confirmOrphanRemoval } = parseSetupActionFlags(b, raw);
        return { removeOrphans, confirmOrphanRemoval };
    };
    test('parsed JSON body (application/json) → flags read straight off req.body', () => {
        assert.deepEqual(flags({ removeOrphans: true, confirmOrphanRemoval: true }, null),
            { removeOrphans: true, confirmOrphanRemoval: true });
        assert.deepEqual(flags({ removeOrphans: false }, null),
            { removeOrphans: false, confirmOrphanRemoval: false });
        assert.deepEqual(flags({}, null),
            { removeOrphans: false, confirmOrphanRemoval: false });
    });
    test('a wrong-shape req.body (non-JSON Content-Type) falls back to rawBody JSON', () => {
        // firebase-functions gives a bogus single-key object for a form-urlencoded body; the raw
        // body still holds the real JSON — the flags must come from there, not be dropped.
        const bogus = { '{"removeOrphans":true,"confirmOrphanRemoval":true}': '' };
        assert.deepEqual(flags(bogus, '{"removeOrphans":true,"confirmOrphanRemoval":true}'),
            { removeOrphans: true, confirmOrphanRemoval: true });
    });
    test('rawBody is used when req.body is empty/undefined', () => {
        assert.deepEqual(flags(undefined, '{"removeOrphans":true}'),
            { removeOrphans: true, confirmOrphanRemoval: false });
        assert.deepEqual(flags(null, Buffer.from('{"removeOrphans":true,"confirmOrphanRemoval":true}')),
            { removeOrphans: true, confirmOrphanRemoval: true });
    });
    test('a real parsed body with removeOrphans present is NOT overridden by rawBody', () => {
        // If req.body already exposes the boolean, trust it (don't re-parse a possibly-stale rawBody).
        assert.deepEqual(flags({ removeOrphans: false }, '{"removeOrphans":true}'),
            { removeOrphans: false, confirmOrphanRemoval: false });
    });
    test('malformed rawBody → flags default off (fail-safe: no sweep), never throws', () => {
        assert.deepEqual(flags(undefined, 'not json {{{'),
            { removeOrphans: false, confirmOrphanRemoval: false });
        assert.deepEqual(flags(undefined, ''),
            { removeOrphans: false, confirmOrphanRemoval: false });
    });
    test('only strict boolean true counts (truthy strings/1 do not enable)', () => {
        // Kept strict when the reader was rebuilt (review D6): the confirm DISABLES accounts, and the
        // reset's `lostDevice` is held to the same rule.
        assert.deepEqual(flags({ removeOrphans: 'true', confirmOrphanRemoval: 1 }, null),
            { removeOrphans: false, confirmOrphanRemoval: false });
        assert.deepEqual(flags('{"removeOrphans":"true","confirmOrphanRemoval":"true"}', undefined),
            { removeOrphans: false, confirmOrphanRemoval: false });
    });
    test('an array body is treated as no-body (falls through to rawBody/empty)', () => {
        assert.deepEqual(flags(['x'], null),
            { removeOrphans: false, confirmOrphanRemoval: false });
    });
    // THE ONE BODY READER (review D6, Nov 2026). This parser kept its own copy after request-helpers.js
    // made one for every endpoint, and answered "no flags" for a body that arrived as a Buffer or a
    // string with no rawBody beside it — the shape requestPasswordReset had already been fixed for.
    test('a Buffer or a string body is read like any other, with no rawBody beside it', () => {
        const json = '{"removeOrphans":true,"confirmOrphanRemoval":true}';
        for (const body of [Buffer.from(json), json]) {
            assert.deepEqual(flags(body, undefined), { removeOrphans: true, confirmOrphanRemoval: true },
                Buffer.isBuffer(body) ? 'a Buffer body' : 'a string body');
        }
    });
    // THE PREVIEWED UIDS (review D1). Absent, or anything that is not a list of uids, is an EMPTY list, which disables nobody.
    test('confirmUids: a list is its distinct non-empty strings, and none or anything else is empty', () => {
        assert.deepEqual(parseSetupActionFlags({ removeOrphans: true }, null).confirmUids, []);
        assert.deepEqual(parseSetupActionFlags({ confirmUids: ['a', 'b', 'a', '', 7, null, 'c'] }, null).confirmUids, ['a', 'b', 'c']);
        for (const bad of ['a', 7, null, { a: 1 }, true]) {
            assert.deepEqual(parseSetupActionFlags({ removeOrphans: true, confirmUids: bad }, null).confirmUids, [], JSON.stringify(bad));
        }
        assert.deepEqual(parseSetupActionFlags(Buffer.from('{"confirmUids":["u1"]}'), undefined).confirmUids, ['u1'], 'through the shared reader');
        assert.deepEqual(parseSetupActionFlags({ confirmUids: ['x'.repeat(129), 'ok'] }, null).confirmUids, ['ok'], 'no uid is that long');
    });
});

describe('resolveRosterAuthConfig', () => {
    const GOOD = {
        activeMembers: ['G. Miller', 'A. Staff', 'S. Siexample', 'M. Mgrexample'],
        roles: { admin: ['G. Miller'], manager: ['M. Mgrexample'] },
    };
    test('valid config returns the lists + a deduped processMembers union', () => {
        const r = resolveRosterAuthConfig(GOOD);
        assert.equal(r.error, undefined);
        assert.deepEqual(r.admin, ['G. Miller']);
        assert.deepEqual(r.manager, ['M. Mgrexample']);
        // processMembers = union(active, admin, manager), deduped, no duplicates.
        assert.deepEqual([...r.processMembers].sort(), ['A. Staff', 'G. Miller', 'M. Mgrexample', 'S. Siexample']);
    });
    test('a role-holder MISSING from activeMembers is still unioned in (lockout guard)', () => {
        const r = resolveRosterAuthConfig({
            activeMembers: ['A. Staff'],
            roles: { admin: ['G. Miller'], manager: [] },
        });
        assert.equal(r.error, undefined);
        assert.ok(r.processMembers.includes('G. Miller'), 'admin unioned in even if absent from activeMembers');
    });
    test('a MANAGER missing from activeMembers is unioned in as well', () => {
        // The case above passes `manager: []`, so dropping `...manager` from the union left this suite
        // and the endpoint suite green (sign-in audit D4). A manager outside the grade lists would then
        // be neither stamped nor protected: the confirmed leaver sweep disables them, and the tier the
        // whole station's on-behalf writes depend on goes with the account.
        const r = resolveRosterAuthConfig({
            activeMembers: ['A. Staff'],
            roles: { admin: ['G. Miller'], manager: ['M. Mgrexample'] },
        });
        assert.equal(r.error, undefined);
        assert.ok(r.processMembers.includes('M. Mgrexample'), 'manager unioned in even if absent from activeMembers');
    });
    test('empty activeMembers → error (fail closed)', () => {
        assert.equal(resolveRosterAuthConfig({ activeMembers: [], roles: { admin: ['G. Miller'] } }).error, 'missing-active-members');
        assert.equal(resolveRosterAuthConfig({ roles: { admin: ['G. Miller'] } }).error, 'missing-active-members');
        assert.equal(resolveRosterAuthConfig(null).error, 'missing-active-members');
    });
    test('empty admin list → error (would lock out admin)', () => {
        assert.equal(resolveRosterAuthConfig({ activeMembers: ['A. Staff'], roles: { admin: [] } }).error, 'empty-admin');
        assert.equal(resolveRosterAuthConfig({ activeMembers: ['A. Staff'], roles: {} }).error, 'empty-admin');
        assert.equal(resolveRosterAuthConfig({ activeMembers: ['A. Staff'] }).error, 'empty-admin');
    });
    test('a missing manager list defaults to empty (not an error)', () => {
        const r = resolveRosterAuthConfig({ activeMembers: ['A. Staff'], roles: { admin: ['G. Miller'] } });
        assert.equal(r.error, undefined);
        assert.deepEqual(r.manager, []);
    });
});

describe('claimsForTier', () => {
    const sets = (a, m) => ({ adminSet: new Set(a), managerSet: new Set(m) });
    test('each tier gets exactly its claims: member, admin, manager', () => {
        for (const [name, tierSets, want, why] of /** @type {[string, any, object, string][]} */ ([
            ['A. Staff', sets([], []), { name: 'A. Staff', member: 'A. Staff' }, 'plain member → { name, member } only'],
            ['G. Miller', sets(['G. Miller'], []), { name: 'G. Miller', member: 'G. Miller', admin: true }, 'admin → { name, member, admin }'],
            ['M. Mgrexample', sets([], ['M. Mgrexample']), { name: 'M. Mgrexample', member: 'M. Mgrexample', manager: true }, 'manager → { name, member, manager }'],
        ])) assert.deepEqual(claimsForTier(name, tierSets), want, why);
    });
    test('admin OUTRANKS manager — a member in both gets admin only, never manager', () => {
        const c = claimsForTier('G. Miller', sets(['G. Miller'], ['G. Miller']));
        assert.deepEqual(c, { name: 'G. Miller', member: 'G. Miller', admin: true });
        assert.equal(c.manager, undefined);
    });
    test('`member` is the roster name itself, so one person\'s claim is never read as another\'s', () => {
        for (const n of ['A. Staff', 'G. Miller', 'M. Mgrexample']) {
            assert.equal(claimsForTier(n, sets(['G. Miller'], ['M. Mgrexample'])).member, n);
        }
    });
});

describe('computeOrphanLabels', () => {
    const active = new Set(['g.miller@myb-roster.local', 'a.staff@myb-roster.local']);
    test('flags a @myb-roster.local account not in the active set', () => {
        const users = [{ uid: 'u1', email: 'b.gone@myb-roster.local', displayName: 'B. Gone' }];
        assert.deepEqual(computeOrphanLabels(users, active), [{ uid: 'u1', label: 'B. Gone' }]);
    });
    test('a display name is shown only when the account\'s address was made from it — its holder can set any', () => {
        // A leaver renamed after a current member was listed under that member's name in the disable
        // preview and the audit (cross-area lead, Nov 2026). The address is the one label it cannot choose.
        const users = [
            { uid: 'u1', email: 'x.gone@myb-roster.local', displayName: 'G. Miller' },
            { uid: 'u2', email: 'y.gone@myb-roster.local', displayName: '   ' },
            { uid: 'u3', email: 'z.gone@myb-roster.local', displayName: 'Z. Gone' },
        ];
        assert.deepEqual(computeOrphanLabels(users, active), [
            { uid: 'u1', label: 'x.gone@myb-roster.local' },
            { uid: 'u2', label: 'y.gone@myb-roster.local' },
            { uid: 'u3', label: 'Z. Gone' },
        ]);
    });
    test('never flags an active member, an already-disabled account, a non-@myb-roster email, or an email-less account', () => {
        const users = [
            { uid: 'u1', email: 'g.miller@myb-roster.local', displayName: 'G. Miller' }, // active → keep
            { uid: 'u2', email: 'old@myb-roster.local', disabled: true },                // already disabled → skip
            { uid: 'u3', email: 'someone@gmail.com' },                                   // not our domain → skip
            { uid: 'u4' },                                                               // no email → skip
        ];
        assert.deepEqual(computeOrphanLabels(users, active), []);
    });
    // SIGN-IN AUDIT, 21 Dec 2026: the filter asked the address alone, so an account holding this app's claims at any
    // other address was in nobody's list — not the preview, the sweep, or the audit that says no leaver can sign in.
    test('an account carrying our claims is one of ours whatever its address, and is named by the claim', () => {
        const boss = { name: 'M. Boss', member: 'M. Boss', manager: true };
        const users = [
            { uid: 'u1', email: 'someone@example.com', displayName: 'G. Miller', customClaims: boss },
            { uid: 'u2', customClaims: { admin: true } },
            { uid: 'u3', email: 'someone@example.com', disabled: true, customClaims: boss },
            { uid: 'u4', email: 'other@example.com', customClaims: { somethingElse: true } },
            { uid: 'u5', email: 'g.miller@myb-roster.local', customClaims: { name: 'G. Miller', member: 'G. Miller', admin: true } },
        ];
        assert.deepEqual(computeOrphanLabels(users, active), [
            { uid: 'u1', label: 'M. Boss (now someone@example.com)' },
            { uid: 'u2', label: 'no email address' },
        ]);
    });
    test('falls back to email as the label when displayName is absent', () => {
        const users = [{ uid: 'u9', email: 'leaver@myb-roster.local' }];
        assert.deepEqual(computeOrphanLabels(users, active), [{ uid: 'u9', label: 'leaver@myb-roster.local' }]);
    });
    test('empty / missing user list → []', () => {
        assert.deepEqual(computeOrphanLabels([], active), []);
        assert.deepEqual(computeOrphanLabels(undefined, active), []);
    });
});

// ── normaliseScanValue + applyColumnScanCrossCheck (the general day-shift defence) ──

describe('normaliseScanValue', () => {
    test('blank tokens normalise to RD', () => {
        for (const t of ['blank', 'BLANK', '', ' - ', 'RD', 'OFF', 'empty']) {
            assert.equal(normaliseScanValue(t), 'RD', `token "${t}"`);
        }
    });
    test('NA and NS are rest days, as the row read has them — the scan needs no day to say so (v25.38)', () => {
        // They were decided by the DAY from v24.22 (an absence Mon–Sat), so the scan took the
        // column's index and gave no signal without one. A rest day on every day needs neither.
        for (const t of ['NA', 'N/A', 'na', 'N.A.', 'NS', 'ns']) assert.equal(normaliseScanValue(t), 'RD', t);
        const warn = console.warn; console.warn = () => {};
        try {
            for (const t of ['NAT', 'ANA']) assert.equal(normaliseScanValue(t), null, `${t} is not a code`);
        } finally { console.warn = warn; }
    });
    test('shift values normalise through the same vocabulary as the row read', () => {
        assert.equal(normaliseScanValue('0530-1130'), '05:30-11:30');
        assert.equal(normaliseScanValue('RDW 06:00-14:00'), 'RDW|06:00-14:00');
        assert.equal(normaliseScanValue('SP'), 'SPARE');
    });
    test('no-signal inputs return null (missing, non-string, unreadable garble)', () => {
        assert.equal(normaliseScanValue(undefined), null);
        assert.equal(normaliseScanValue(null), null);
        assert.equal(normaliseScanValue({}), null);
        assert.equal(normaliseScanValue(() => {}), null);   // inherited-property lookup
        assert.equal(normaliseScanValue('total garble ###'), null);
    });
});

describe('applyColumnScanCrossCheck', () => {
    const DATES = [
        '2026-03-29', '2026-03-30', '2026-03-31',
        '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ];
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    /** Build a shifts map from 7 values (Sun→Sat). */
    const shiftsOf = vals => Object.fromEntries(DATES.map((d, i) => [d, vals[i]]));
    /** Build a columnScan where this member's column values are the 7 given (raw scan grammar). */
    const scanOf = vals => Object.fromEntries(HEADERS.map((h, i) => [h, { 'G. Miller': vals[i] }]));

    // The TRUE week used throughout, as an honest row read gives it since v22.25: an EMPTY Sunday (a
    // rest day) and an EMPTY Wednesday (the unread-cell question) — the cell a drifting row read drops
    // — with the other days off PRINTED. Written as RD, both empty cells let a repair that wrote the
    // dropped Wednesday as a rest day pass for correct (import-server-4).
    const TRUE_ROW  = ['RD', '06:00-14:00', '07:00-15:00', blankCellMeaning(3, 'Wednesday'), '08:00-16:00', '09:00-17:00', 'RD'];
    const TRUE_SCAN = ['blank', '06:00-14:00', '07:00-15:00', 'blank', '08:00-16:00', '09:00-17:00', 'RD'];
    // The row read that dropped the empty Wednesday: Thursday on, one day left, and the slot it ran out
    // of reported empty — the Saturday question.
    const DRIFTED   = ['RD', '06:00-14:00', '07:00-15:00', '08:00-16:00', '09:00-17:00', 'RD', blankCellMeaning(6, 'Saturday')];

    test('mid-week LEFT drift (blank Wednesday dropped) is repaired to the honest read — the dropped cell a question', () => {
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(DRIFTED) }];
        applyColumnScanCrossCheck(entries, scanOf(TRUE_SCAN), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(TRUE_ROW),
            'the right-shift repair must restore the true week, its empty Wednesday a question and not a rest day');
    });

    test('the scan’s columns are found by DAY, as the row’s cells are — a scan keyed "Sunday" beside headers "Sun" still checks the row', () => {
        // The model writes the headers and the scan's keys itself, and the row read was made tolerant of
        // exactly this drift in v16.84. Read by the header's exact spelling, no column gave a signal, the
        // check never ran, and a drifted row reached the review unrepaired.
        const FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const keyedFull = Object.fromEntries(FULL.map((h, i) => [h, { 'A. Person': TRUE_SCAN[i] }]));
        const entries = [{ memberName: 'A. Person', shifts: shiftsOf(DRIFTED) }];
        const w = console.warn; console.warn = () => {};
        try {
            const st = applyColumnScanCrossCheck(entries, keyedFull, HEADERS, DATES);
            assert.equal(st.checked, 1, 'the scan gave no signal on any day — the check did not run');
            assert.deepEqual(entries[0].shifts, shiftsOf(TRUE_ROW), 'the drift was not repaired');
            // The header's own spelling still comes first, as the row read's does: a column under that
            // exact key is the one read, whatever another key naming the same day says.
            const both = { ...keyedFull, ...Object.fromEntries(HEADERS.map((h, i) => [h, { 'A. Person': TRUE_SCAN[i] }])) };
            for (const day of FULL) both[day] = { 'A. Person': 'AL' };
            const agreeing = [{ memberName: 'A. Person', shifts: shiftsOf(TRUE_ROW) }];
            applyColumnScanCrossCheck(agreeing, both, HEADERS, DATES);
            assert.deepEqual(agreeing[0].shifts, shiftsOf(TRUE_ROW));
        } finally { console.warn = w; }
    });

    test('RIGHT drift is repaired too (the direction the Sunday pass never caught)', () => {
        // A ghost Monday pushed every value a day late. The true Saturday is EMPTY, so the vacated
        // Saturday is the question an honest read gives — never the rest day the scan's "blank" became.
        const honest  = ['RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', blankCellMeaning(6, 'Saturday')];
        const scan    = ['blank', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', 'blank'];
        const drifted = ['RD', 'RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(honest));
    });

    // THE VACATED SLOT (import-server-4). A repair leaves one cell with no row reading at all — the
    // dropped one, or the Saturday a ghost cell pushed off the end — and fills it from the column scan,
    // whose "blank" is already RD by then. A scan blank is not a printed rest day, so Monday to Saturday
    // the slot takes the question an honest read of an empty cell gives; a printed code stays what it says.
    for (const blank of ['blank', 'BLANK', '-', 'EMPTY', '']) {
        test(`a dropped weekday the scan read as ${JSON.stringify(blank)} comes back as the question, not a rest day`, () => {
            const scan = [...TRUE_SCAN]; scan[3] = blank;
            const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(DRIFTED) }];
            applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
            assert.match(entries[0].shifts[DATES[3]], /^UNKNOWN\|no Wednesday cell was read/);
            assert.equal(entries[0].shifts[DATES[4]], '08:00-16:00', 'and the rest of the week is realigned');
        });
    }

    test('a dropped weekday the scan read as a PRINTED rest code stays a rest day', () => {
        for (const printed of ['RD', 'OFF', 'NA', 'NS']) {
            const scan = [...TRUE_SCAN]; scan[3] = printed;
            const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(DRIFTED) }];
            applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
            assert.equal(entries[0].shifts[DATES[3]], 'RD', `a Wednesday printed ${printed}`);
        }
    });

    test('the ghost-cell repair\'s vacated Saturday: a question when the scan saw it empty, a rest day when printed', () => {
        const drifted = ['RD', 'RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00'];
        const satAfter = (/** @type {string} */ sat) => {
            const scan = ['blank', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', sat];
            const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
            applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
            return entries[0].shifts[DATES[6]];
        };
        assert.match(satAfter('BLANK'), /^UNKNOWN\|no Saturday cell was read/);
        assert.equal(satAfter('RD'), 'RD');
    });

    test('a dropped SUNDAY is the rest day a blank Sunday is — the vacated slot follows the day rule', () => {
        // The classic full-row drift with a worked Saturday, so the cross-check itself can realign it.
        const honest  = ['RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', '10:00-18:00'];
        const scan    = ['BLANK', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', '10:00-18:00'];
        const drifted = ['06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', '10:00-18:00', blankCellMeaning(6, 'Saturday')];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(honest));
    });

    test('an isolated single-cell disagreement is flagged UNREADABLE, not repaired or overwritten', () => {
        const oneOff  = [...TRUE_ROW]; oneOff[4] = '10:00-18:00';   // Thu differs from scan
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(oneOff) }];
        applyColumnScanCrossCheck(entries, scanOf(TRUE_SCAN), HEADERS, DATES);
        const thu = entries[0].shifts[DATES[4]];
        assert.ok(thu.startsWith('UNKNOWN|'), `expected UNKNOWN sentinel, got "${thu}"`);
        assert.ok(thu.includes('10:00-18:00') && thu.includes('08:00-16:00'),
            'the sentinel must carry BOTH readings for the admin');
        // Every other day untouched.
        for (const i of [0, 1, 2, 3, 5, 6]) assert.equal(entries[0].shifts[DATES[i]], TRUE_ROW[i]);
    });

    test('scattered multi-cell disagreement with NO clean shift → each cell flagged, none overwritten', () => {
        const messy   = [...TRUE_ROW]; messy[1] = '11:00-19:00'; messy[5] = 'AL';
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(messy) }];
        applyColumnScanCrossCheck(entries, scanOf(TRUE_SCAN), HEADERS, DATES);
        assert.ok(entries[0].shifts[DATES[1]].startsWith('UNKNOWN|'));
        assert.ok(entries[0].shifts[DATES[5]].startsWith('UNKNOWN|'));
        assert.equal(entries[0].shifts[DATES[4]], TRUE_ROW[4], 'agreeing cells stay');
    });

    test('fail-open: no columnScan / missing member / unreadable scan values → row untouched', () => {
        const drifted = DRIFTED;
        const a = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(a, undefined, HEADERS, DATES);
        assert.deepEqual(a[0].shifts, shiftsOf(drifted));
        assert.equal(applyColumnScanCrossCheck(a, null, HEADERS, DATES).checked, 0, 'a scan sent as null is no scan, not a crash');
        assert.deepEqual(a[0].shifts, shiftsOf(drifted));

        const b = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(b, Object.fromEntries(HEADERS.map(h => [h, { 'S. Other': 'RD' }])), HEADERS, DATES);
        assert.deepEqual(b[0].shifts, shiftsOf(drifted));

        const c = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(c, scanOf(Array(7).fill('### garble ###')), HEADERS, DATES);
        assert.deepEqual(c[0].shifts, shiftsOf(drifted));
    });

    // THE REPAIR'S TWO THRESHOLDS, AT THEIR EDGES (test audit, 7 Nov 2026). A repair needs at least
    // two disagreeing days and five signalled ones. The isolated-cell case above puts its one
    // disagreement on Thursday, where neither shift could ever verify, so it never tests the "two";
    // and a "<5" case with three signalled days passed a floor of four too. Both lowered thresholds
    // left every suite green.
    test('ONE disagreement on a Saturday is a question — never silently "repaired" to a rest day', () => {
        // Saturday is the one place a lone disagreement CAN verify as a shift (nothing follows it), so
        // with the "two" lowered to one, a worked Saturday the scan read as blank is rewritten — once to
        // RD, a MATCH on a rest-day base that the review never shows, and since import-server-4 to the
        // unread-cell question — and either way the shift that was read is gone. The week has no unread
        // cell of its own, because a question agrees with nothing and would stop any repair verifying.
        const row  = ['RD', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', '10:00-18:00'];
        const scan = ['blank', '06:00-14:00', '07:00-15:00', 'RD', '08:00-16:00', '09:00-17:00', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        const sat = entries[0].shifts[DATES[6]];
        assert.ok(sat.startsWith('UNKNOWN|'), `a worked Saturday was resolved without asking: "${sat}"`);
        assert.ok(sat.includes('10:00-18:00'), 'the admin must see the shift that was read');
    });

    test('FOUR signalled days are still too few to repair, even when a shift would verify', () => {
        // Under a floor of four this exact read IS repaired (the suffix shift from Wednesday agrees on
        // all four columns), which is how the boundary shows: five is the line, four is under it.
        // A repaired Wednesday is a question too since import-server-4, so the assertion names the
        // DISAGREEMENT question, which only flagging writes.
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(DRIFTED) }];
        const four = { 'Wed': { 'G. Miller': 'blank' }, 'Thu': { 'G. Miller': '08:00-16:00' },
                       'Fri': { 'G. Miller': '09:00-17:00' }, 'Sat': { 'G. Miller': 'blank' } };
        applyColumnScanCrossCheck(entries, four, HEADERS, DATES);
        assert.match(entries[0].shifts[DATES[3]], /^UNKNOWN\|08:00-16:00 or Rest day\?/, 'Wed must be flagged, not repaired');
        assert.ok(entries[0].shifts[DATES[4]].startsWith('UNKNOWN|'), 'Thu must be flagged too');
        // …and FIVE are enough: with Tuesday's column too, the same read is repaired and counted as checked.
        const five = [{ memberName: 'G. Miller', shifts: shiftsOf(DRIFTED) }];
        const st = applyColumnScanCrossCheck(five, { 'Tue': { 'G. Miller': '07:00-15:00' }, ...four }, HEADERS, DATES);
        assert.deepEqual([five[0].shifts, st.checked], [shiftsOf(TRUE_ROW), 1]);
    });

    test('agreement in RDW and keyword vocabulary (scan raw forms normalise before comparing)', () => {
        const row  = ['RD', 'RDW|06:00-14:00', 'SPARE', 'RD', 'AL', 'TRG RDW', 'RD'];
        const scan = ['blank', 'RDW 06:00-14:00', 'SP', '-', 'A/L', 'TRG RDW', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(row), 'vocabulary differences are not disagreements');
    });

    // ── Rest ↔ Absence resolution (OD/HA reliability) ─────────────────────────────
    test('a Mon–Thu OD block the row read as RD but the column scan read as absence → recorded as Absent', () => {
        // The case it was written for: an "OD" block, weeks long, that the parsed row missed
        // (read blank→RD) but the column scan caught (OD→SICK). Each such cell must record the
        // absence, not drop it as UNREADABLE.
        const row  = ['RD', 'RD', 'RD', 'RD', 'RD', '09:00-17:00', 'RD'];
        const scan = ['blank', 'OD', 'OD', 'OD', 'OD', '09:00-17:00', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts,
            shiftsOf(['RD', 'SICK', 'SICK', 'SICK', 'SICK', '09:00-17:00', 'RD']),
            'the OD block records as Absent (SICK), never dropped to RD or flagged UNREADABLE');
    });

    test('Rest↔Absent resolves in either read order (SICK row vs RD scan, and vice versa)', () => {
        const row  = ['RD', 'SICK', 'RD', '08:00-16:00', 'RD', 'RD', 'RD'];   // row saw the absence Mon
        const scan = ['blank', 'blank', 'HA', '08:00-16:00', 'blank', 'blank', 'blank']; // scan saw it Tue
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.equal(entries[0].shifts[DATES[1]], 'SICK', 'Mon: SICK(row) ↔ RD(scan) → Absent');
        assert.equal(entries[0].shifts[DATES[2]], 'SICK', 'Tue: RD(row) ↔ HA(scan) → Absent');
    });

    test('ONLY Rest against Absent records an absence (OFF is rest too); every other pair is asked, each reading named in the app’s words', () => {
        const row  = ['RD', '06:00-14:00', 'OFF', 'OFF', 'AL', 'SPARE', 'RDW|10:00-18:00'];
        const scan = ['blank', '06:00-14:00', '07:00-15:00', 'OD', 'OD', '09:00-17:00', '11:00-19:00'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        const w = console.warn; console.warn = () => {};
        try {
            const st = applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
            const asked = (/** @type {string} */ q) => `UNKNOWN|${q}? (PDF unclear)`;
            assert.deepEqual(DATES.slice(2).map(d => entries[0].shifts[d]),
                [asked('Rest day or 07:00-15:00'), 'SICK', asked('AL or Absent'), asked('Spare or 09:00-17:00'), asked('RDW 10:00-18:00 or 11:00-19:00')]);
            assert.deepEqual(st.choices[`G. Miller|${DATES[2]}`], ['OFF', '07:00-15:00']);
        } finally { console.warn = w; }
    });

    test('a Sunday Rest↔Absent disagreement is NOT auto-resolved (Sunday is non-contracted)', () => {
        const row  = ['RD', 'RD', '06:00-14:00', 'RD', '08:00-16:00', 'RD', 'RD'];
        const scan = ['SICK', 'blank', '06:00-14:00', 'blank', '08:00-16:00', 'blank', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.ok(entries[0].shifts[DATES[0]].startsWith('UNKNOWN|'), 'Sunday absence must not be recorded');
    });

    test('a flagged cell records BOTH candidate values, so the review table can offer a pick', () => {
        // The prose message names both readings; these are the same two as VALUES. Without them the
        // review row is a dead end — it shows the ambiguity and the admin has to leave the upload and
        // record the day by hand in Change a Shift (owner report, Jul 2026).
        const row  = ['RD', 'AL', 'RD', 'RD', '08:00-16:00', 'RD', 'RD'];
        const scan = ['blank', 'blank', 'blank', 'blank', '08:00-16:00', 'blank', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        const st = applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.ok(entries[0].shifts[DATES[1]].startsWith('UNKNOWN|'), 'still flagged, still never auto-written');
        assert.deepEqual(st.choices[`G. Miller|${DATES[1]}`], ['AL', 'RD'],
            'row read first, column scan second — the same order the message names them');
    });

    test('an auto-RESOLVED disagreement offers no choice (there is nothing left to ask)', () => {
        const row  = ['RD', 'SICK', 'RD', 'RD', '08:00-16:00', 'RD', 'RD'];
        const scan = ['blank', 'blank', 'blank', 'blank', '08:00-16:00', 'blank', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        const st = applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.equal(entries[0].shifts[DATES[1]], 'SICK', 'Rest↔Absent still resolves to the absence');
        assert.deepEqual({ ...st.choices }, {}, 'resolved cells must not also appear as an open question');
    });

    test('the "couldn\'t read" message uses app language (Absent), never the internal SICK value', () => {
        // A SICK-vs-AL disagreement is NOT rest↔absence, so it still flags — but the message must
        // say "Absent", not "SICK" (staff-facing wording rule).
        const row  = ['RD', 'SICK', 'RD', 'RD', '08:00-16:00', 'RD', 'RD'];
        const scan = ['blank', 'AL', 'blank', 'blank', '08:00-16:00', 'blank', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        const flagged = entries[0].shifts[DATES[1]];
        assert.ok(flagged.startsWith('UNKNOWN|'), 'still flagged (SICK vs AL is a real ambiguity)');
        assert.ok(flagged.includes('Absent') && !flagged.includes('SICK'), `message must say Absent, not SICK: "${flagged}"`);
        assert.ok(flagged.includes('AL'), 'and still names the other reading');
    });

    test('…and names an Other day whole, in the words the review shows it by — a time cut short reads as another time', async () => {
        const { OTHER_FLAVOURS } = await import('../override-utils.js');
        const { OTHER_DAY_NAMES } = require('./functions/roster-other-days.js');
        assert.deepEqual({ ...OTHER_DAY_NAMES }, Object.fromEntries(Object.entries(OTHER_FLAVOURS).map(([k, f]) => [k, f.full])));
        for (const [read, scanned, words] of [['ASSESS RDW 10:30-22:30', 'UNION RDW 10:30-22:30', 'Assessment RDW 10:30-22:30 or Union RDW 10:30-22:30'],
            ['TRG', 'RDW 10:30-22:30', 'Training or RDW 10:30-22:30']]) {
            const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(['RD', read, 'RD', 'RD', '08:00-16:00', 'RD', 'RD']) }];
            const st = applyColumnScanCrossCheck(entries, scanOf(['blank', scanned, 'blank', 'blank', '08:00-16:00', 'blank', 'blank']), HEADERS, DATES);
            assert.equal(entries[0].shifts[DATES[1]], `UNKNOWN|${words}? (PDF unclear)`);
            assert.deepEqual(st.choices[`G. Miller|${DATES[1]}`], [read, normaliseShift(scanned)], 'the pick still carries the values');
        }
    });
});

// ── v16.69 cross-check hardening: copied-scan safety, OFF equivalence, RDW upgrade ──

describe('applyColumnScanCrossCheck — review-fix hardening', () => {
    const DATES = [
        '2026-03-29', '2026-03-30', '2026-03-31',
        '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ];
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const shiftsOf = vals => Object.fromEntries(DATES.map((d, i) => [d, vals[i]]));
    const scanOf   = vals => Object.fromEntries(HEADERS.map((h, i) => [h, { 'G. Miller': vals[i] }]));

    test('a LEFT realignment never invents a rest day for a Saturday the column scan did not read', () => {
        // The scan is honest but omits this member from the Saturday column (fail-open per cell).
        // The realigned Saturday has no reading at all — it is a question, not a rest day (v22.19).
        const row = ['RD', '06:00-14:00', '06:00-14:00', '09:00-17:00', '07:00-15:00', '07:00-15:00', 'AL'];
        const scan = scanOf(['blank', '06:00-14:00', '06:00-14:00', '07:00-15:00', '07:00-15:00', 'AL', undefined]);
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        const w = console.warn; console.warn = () => {};
        try { applyColumnScanCrossCheck(entries, scan, HEADERS, DATES); } finally { console.warn = w; }
        assert.equal(entries[0].shifts[DATES[5]], 'AL', 'the realignment itself still happens');
        assert.match(entries[0].shifts[DATES[6]], /^UNKNOWN\|/, 'an unread Saturday must not become RD');
    });

    test('PIPELINE ORDER: a columnScan lazily COPIED from a drifted row must not reverse the Sunday repair', () => {
        // True week: blank Sunday, then m t w th f s. Row read is the classic full-row LEFT drift,
        // its empty trailing Saturday arriving as the blank-Saturday question (since v22.25).
        const drifted  = ['06:00-14:00', '07:00-15:00', '08:00-16:00', 'RD', '09:00-17:00', '10:00-18:00', blankCellMeaning(6, 'Saturday')];
        const trueWeek = ['RD', '06:00-14:00', '07:00-15:00', '08:00-16:00', 'RD', '09:00-17:00', '10:00-18:00'];
        const entries  = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        // The model copied columnScan from its own (drifted) row read — reporting that Saturday blank.
        const copiedScan = scanOf([...drifted.slice(0, 6), 'blank']);
        // Production order (index.js): cross-check FIRST (copied scan agrees → no-op) …
        applyColumnScanCrossCheck(entries, copiedScan, HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(drifted), 'copied scan must be a no-op');
        // … THEN the Sunday corrections (sundayScan says blank, Sat empty → Case-A right-shift).
        applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, true, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(trueWeek),
            'the Case-A repair must land LAST and stand — reversing it was the v16.68 review finding');
    });

    test('OFF in the row read is equivalent to RD in the scan — no false UNREADABLE flood on CES rosters', () => {
        const row  = ['OFF', '06:00-14:00', 'OFF', 'OFF', '07:00-15:00', 'OFF', 'OFF'];
        const scan = ['blank', '06:00-14:00', 'OFF', 'blank', '07:00-15:00', '-', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(row), 'OFF days must not be flagged');
    });

    test('RDW marker dropped by the ROW read is upgraded from the scan (per-cell, no flag)', () => {
        const row  = ['RD', '06:00-14:00', 'RD', 'RD', '08:00-16:00', 'RD', 'RD'];
        const scan = ['blank', 'RDW 06:00-14:00', 'blank', 'blank', '08:00-16:00', 'blank', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.equal(entries[0].shifts[DATES[1]], 'RDW|06:00-14:00', 'row upgraded to the RDW form');
        assert.equal(entries[0].shifts[DATES[4]], '08:00-16:00', 'agreeing plain time untouched');
    });

    test('RDW marker dropped by the SCAN keeps the row value (no downgrade, no flag)', () => {
        const row  = ['RD', 'RDW|06:00-14:00', 'RD', 'RD', '08:00-16:00', 'RD', 'RD'];
        const scan = ['blank', '06:00-14:00', 'blank', 'blank', '08:00-16:00', 'blank', 'blank'];
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(scan), HEADERS, DATES);
        assert.equal(entries[0].shifts[DATES[1]], 'RDW|06:00-14:00', 'row RDW preserved');
    });
});

// ── applyColumnScanCrossCheck — coverage stats (v16.70) ───────────────────────

describe('applyColumnScanCrossCheck coverage stats', () => {
    const DATES = [
        '2026-03-29', '2026-03-30', '2026-03-31',
        '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04',
    ];
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const shiftsOf = vals => Object.fromEntries(DATES.map((d, i) => [d, vals[i]]));
    const ROW = ['RD', '06:00-14:00', 'RD', 'RD', '07:00-15:00', 'RD', 'RD'];

    test('missing columnScan → { checked: 0 } (the fail-open the review UI must surface)', () => {
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(ROW) }];
        const st = applyColumnScanCrossCheck(entries, undefined, HEADERS, DATES);
        assert.equal(st.checked, 0);
        assert.equal(st.total, 1);
        // No scan ⇒ no disagreements ⇒ nothing for the review table to offer as a pick.
        assert.deepEqual({ ...st.choices }, {});
    });

    test('full scan coverage → checked === total', () => {
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(ROW) }];
        const scan = Object.fromEntries(HEADERS.map((h, i) => [h, { 'G. Miller': ROW[i] === 'RD' ? 'blank' : ROW[i] }]));
        const st = applyColumnScanCrossCheck(entries, scan, HEADERS, DATES);
        assert.equal(st.checked, 1);
        assert.equal(st.total, 1);
        assert.deepEqual({ ...st.choices }, {}, 'the two reads agree everywhere — nothing to resolve');
    });

    test('a member with <5 signalled days does not count as checked (partial)', () => {
        const entries = [
            { memberName: 'G. Miller',   shifts: shiftsOf(ROW) },
            { memberName: 'L. Spexample', shifts: shiftsOf(ROW) },
        ];
        // Full coverage for Miller; only 2 columns carry Spexample.
        const scan = Object.fromEntries(HEADERS.map((h, i) => {
            const col = { 'G. Miller': ROW[i] === 'RD' ? 'blank' : ROW[i] };
            if (h === 'Mon' || h === 'Thu') col['L. Spexample'] = ROW[i];
            return [h, col];
        }));
        const st = applyColumnScanCrossCheck(entries, scan, HEADERS, DATES);
        assert.equal(st.checked, 1);
        assert.equal(st.total, 2);
    });
});

// ── shouldRecordResetRequest — the throttle on the public reset-request endpoint ────────────────
// The one piece of judgement in an otherwise mechanical endpoint, so it lives here as a pure
// function. Note what it is NOT for: the collection cannot grow past the roster (the doc id IS the
// member name), so this is not the flood defence — it stops repeat taps inflating the `count` the
// admin reads as "how stuck is this person", and stops each tap being a notification.
describe('shouldRecordResetRequest', () => {
    const TEN_MIN = 10 * 60 * 1000;
    const NOW = 1_700_000_000_000;

    test('records a first-ever request', () => {
        assert.equal(shouldRecordResetRequest(null, NOW, TEN_MIN), true);
        assert.equal(shouldRecordResetRequest(undefined, NOW, TEN_MIN), true);
    });

    test('absorbs a repeat inside the window', () => {
        assert.equal(shouldRecordResetRequest(NOW - 1000, NOW, TEN_MIN), false);
        assert.equal(shouldRecordResetRequest(NOW - (TEN_MIN - 1), NOW, TEN_MIN), false);
    });

    test('records again once the window has passed (boundary is inclusive)', () => {
        assert.equal(shouldRecordResetRequest(NOW - TEN_MIN, NOW, TEN_MIN), true);
        assert.equal(shouldRecordResetRequest(NOW - (TEN_MIN + 1), NOW, TEN_MIN), true);
    });

    // Fail OPEN on junk: a member who cannot sign in must never be blocked from asking because a
    // stored timestamp was unreadable. Recording a duplicate costs the admin one extra row; refusing
    // to record leaves them with no way to ask at all.
    test('treats junk or impossible timestamps as never-asked', () => {
        for (const bad of [NaN, 'yesterday', {}, 0, -1, null]) {
            assert.equal(shouldRecordResetRequest(/** @type {any} */ (bad), NOW, TEN_MIN), true,
                `${String(bad)} should be treated as never-asked`);
        }
    });

    // A device clock ahead of the server would make (now - last) negative.
    test('a future timestamp does not permanently block requests… it absorbs, never throws', () => {
        assert.equal(shouldRecordResetRequest(NOW + 60_000, NOW, TEN_MIN), false);
    });
});

// ── buildResetRequestNotice — the admin's push wording (Phase 2) ────────────────────────────────
// The notification IS the product of this feature, so its text is asserted rather than eyeballed.
// It is also the only place the queue depth is user-visible outside the Operations card, and the
// two must agree — the endpoint feeds both from the same resetRequests count.
describe('buildResetRequestNotice', () => {
    test('a single waiting request names the member and does not mention others', () => {
        const n = buildResetRequestNotice('S. Siexample', 1);
        assert.equal(n.headline, 'Reset requests — 1 waiting');
        assert.equal(n.body, 'S. Siexample asked for a password reset.');
        assert.ok(!/other/.test(n.body));
    });

    test('the headline carries the queue depth, because the tag makes each push REPLACE the last', () => {
        assert.equal(buildResetRequestNotice('S. Siexample', 3).headline, 'Reset requests — 3 waiting');
        assert.equal(buildResetRequestNotice('S. Siexample', 12).headline, 'Reset requests — 12 waiting');
    });

    test('names the member who just asked, and counts the OTHERS (not the total) in the body', () => {
        // ONE wording for any count (owner, 26 Nov 2026): the single request's sentence, then the others.
        assert.equal(buildResetRequestNotice('S. Siexample', 2).body,
                     'S. Siexample asked for a password reset. 1 other waiting.');
        assert.equal(buildResetRequestNotice('S. Siexample', 4).body,
                     'S. Siexample asked for a password reset. 3 others waiting.');
    });

    // Fail SAFE, never throw: this runs inside the public endpoint's success path, and the caller
    // already degrades a failed count read to 1. A junk value must produce a sane notification, not
    // "NaN waiting" — and certainly not an exception that loses the notification.
    test('coerces junk, zero and negative counts to a single waiting request', () => {
        for (const bad of [0, -5, NaN, null, undefined, 'lots', {}]) {
            const n = buildResetRequestNotice('S. Siexample', /** @type {any} */ (bad));
            assert.equal(n.headline, 'Reset requests — 1 waiting', `${String(bad)} → 1`);
            assert.ok(!/NaN|undefined|null/.test(n.headline + n.body));
        }
    });

    test('a fractional count is floored rather than rendered with a decimal point', () => {
        assert.equal(buildResetRequestNotice('S. Siexample', 2.7).headline, 'Reset requests — 2 waiting');
    });

    // The design language's truncation budgets (.claude/rules/notifications.md): title <= ~40 chars
    // INCLUDING the leading emoji, body <= ~80. buildPushPayload clips past those, so anything that
    // trips this test would reach a real phone silently ellipsised.
    test('stays inside the design language budgets for the longest realistic inputs', () => {
        const longest = teamMembers.reduce((a, m) => (m.name.length > a.length ? m.name : a), '');
        for (const pending of [1, 2, 10, 99]) {
            const n = buildResetRequestNotice(longest, pending);
            assert.ok(`🙋 ${n.headline}`.length <= 40, `title too long: ${n.headline}`);
            assert.ok(n.body.length <= 80, `body too long: ${n.body}`);
        }
    });

    // Tone rules, asserted rather than trusted: calm and factual, no exclamation, exactly one emoji
    // and it leads the TITLE (never the body).
    test('follows the notification tone rules', () => {
        const n = buildResetRequestNotice('S. Siexample', 2);
        assert.ok(!/!/.test(n.headline + n.body), 'no exclamation marks');
        assert.ok(!/\p{Extended_Pictographic}/u.test(n.headline + n.body),
                  'the emoji is added by buildPushPayload, never baked into the text');
        assert.ok(!/urgent|immediately|locked out/i.test(n.headline + n.body),
                  'a request is not proof of urgency — the admin decides (AUTH_AND_SESSIONS.md → "The reset-request queue")');
    });
});

// ── summariseSignIns — the exact unique-account count (v18.96) ──────────────────────────────────
// The Usage card's "active accounts" is device-deduped, so a member on a phone AND a laptop counts
// twice. This is the exact counterpart, and every judgement that could silently distort a headcount
// lives in this pure function — so it is asserted rather than eyeballed in a Cloud Function log.
describe('summariseSignIns', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const NOW = 1_700_000_000_000;
    /** The roster allowlist most tests use. */
    const ROSTER = new Set(['a.one@myb-roster.local', 'b.two@myb-roster.local',
                            'c.three@myb-roster.local', 'd.four@myb-roster.local',
                            'e.five@myb-roster.local']);
    /** @param {string} email @param {number|null} agoDays @param {boolean} [disabled] */
    const user = (email, agoDays, disabled = false) => ({
        email,
        disabled,
        metadata: { lastSignInTime: agoDays === null ? null : new Date(NOW - agoDays * DAY).toUTCString() },
    });

    test('counts each account once, in every window it qualifies for', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 1),      // within 7 and 30
            user('b.two@myb-roster.local', 20),     // within 30 only
            user('c.three@myb-roster.local', 200),  // neither
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 3, last7: 1, last30: 2, neverSignedIn: 0, active7: 1, active30: 2 });
    });

    // Uniqueness is a property of the DATA here, not something the function enforces — Firebase has
    // one record per account no matter how many devices signed in on it. That is the whole reason
    // this route exists, so pin it: many sign-ins on one account is still one account.
    test('one account is one account however many devices it signed in from', () => {
        const stats = summariseSignIns([user('a.one@myb-roster.local', 0)], NOW, ROSTER);
        assert.equal(stats.total, 1);
        assert.equal(stats.last30, 1);
    });

    // The actionable number: provisioned by Set up accounts, never used. Firebase leaves
    // lastSignInTime empty for those. Treating it as an old sign-in would hide exactly the people
    // worth chasing.
    test('an account that has never signed in is counted as such, not as a stale sign-in', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', null),
            { email: 'b.two@myb-roster.local' },                       // no metadata at all
            { email: 'c.three@myb-roster.local', metadata: {} },       // metadata, no field
            { email: 'd.four@myb-roster.local', metadata: { lastSignInTime: 'not a date' } },
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 4, last7: 0, last30: 0, neverSignedIn: 4, active7: 0, active30: 0 });
    });

    // A leaver is not a provisioned account waiting to be used. Counting them in `total` would
    // permanently depress the "N of M" ratio the card shows.
    test('disabled (leaver) accounts are ignored entirely, including in the total', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 1),
            user('b.two@myb-roster.local', 1, /* disabled */ true),
            user('c.three@myb-roster.local', null, /* disabled */ true),
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0, active7: 1, active30: 1 });
    });

    // THE v18.97 FIX (external review). Disabling leavers is a MANUAL admin action ("Set up accounts
    // → Disable accounts for leavers"); until it is run — or if it failed on one account — an ENABLED
    // account exists for someone no longer on the roster. Filtering on "not disabled" counted them,
    // inflating both the total and the never-signed-in figure on a card that says "exact".
    test('an ENABLED account that is no longer on the roster is excluded', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 1),
            user('gone.leaver@myb-roster.local', 400),      // enabled orphan, sweep not yet run
            user('never.leaver@myb-roster.local', null),    // enabled orphan, never used
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0, active7: 1, active30: 1 });
    });

    test('a non-roster account of any kind in the project is excluded', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 1),
            user('someone@gmail.com', 1),
            user('service-account@example.com', null),
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0, active7: 1, active30: 1 });
    });

    // As recordUsage leaves the master admin's opens out, or the two halves of the card would disagree. The caller
    // omits them from the allowlist rather than passing a separate denylist.
    test('the master admin is excluded by absence from the allowlist, case-insensitively', () => {
        const stats = summariseSignIns([
            user('G.Miller@MYB-Roster.local', 1),   // the master admin: not in ROSTER
            user('A.One@MYB-Roster.local', 1),      // roster member, mixed case
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0, active7: 1, active30: 1 });
    });

    test('an account with no email is skipped rather than counted as never-signed-in', () => {
        const stats = summariseSignIns([{ metadata: { lastSignInTime: null } }], NOW, ROSTER);
        assert.deepEqual(stats, { total: 0, last7: 0, last30: 0, neverSignedIn: 0, active7: 0, active30: 0 });
    });

    // ACTIVE PEOPLE (19 Dec 2026): the later of the sign-in and the last token refresh. A member who signed in
    // 50 days ago and has used the app every day since is ACTIVE, though not a recent sign-in — the gap the
    // card used to spend three sentences explaining.
    test('active7 / active30 read the last token refresh, so a long session still counts as in use', () => {
        const withRefresh = (email, signInAgo, refreshAgo) => ({ email, disabled: false, metadata: {
            lastSignInTime: new Date(NOW - signInAgo * DAY).toUTCString(),
            lastRefreshTime: refreshAgo === null ? null : new Date(NOW - refreshAgo * DAY).toUTCString() } });
        const stats = summariseSignIns([
            withRefresh('a.one@myb-roster.local', 50, 1),       // old sign-in, used yesterday
            withRefresh('b.two@myb-roster.local', 50, 20),      // old sign-in, used 20 days ago
            withRefresh('c.three@myb-roster.local', 3, null),   // no refresh recorded: the sign-in stands
            withRefresh('d.four@myb-roster.local', 2, 90),      // a refresh OLDER than the sign-in never hides it
            withRefresh('e.five@myb-roster.local', 120, 100),   // neither
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 5, last7: 2, last30: 2, neverSignedIn: 0, active7: 3, active30: 4 });
    });

    test('an unreadable refresh time falls back to the sign-in, never to "inactive"', () => {
        const stats = summariseSignIns([{ email: 'a.one@myb-roster.local', metadata: {
            lastSignInTime: new Date(NOW - DAY).toUTCString(), lastRefreshTime: 'not a date' } }], NOW, ROSTER);
        assert.equal(stats.active7, 1);
    });

    // Inclusive boundary, same convention as shouldRecordResetRequest.
    test('the window boundary is inclusive', () => {
        assert.equal(summariseSignIns([user('a.one@myb-roster.local', 7)],  NOW, ROSTER).last7,  1);
        assert.equal(summariseSignIns([user('a.one@myb-roster.local', 30)], NOW, ROSTER).last30, 1);
        // One second past each boundary both accounts drop out of their OWN window — but the
        // 7-day one is still comfortably inside 30 days, so it moves down a band rather than away.
        const justOver = summariseSignIns(
            [user('a.one@myb-roster.local', 30), user('b.two@myb-roster.local', 7)], NOW + 1000, ROSTER);
        assert.equal(justOver.last7,  0);
        assert.equal(justOver.last30, 1);
        // The two figures the card SHOWS, at the same edges: signed in long ago, last used exactly then.
        const used = (/** @type {number} */ days, now = NOW) => { const s = summariseSignIns([{ email: 'a.one@myb-roster.local', metadata: {
            lastSignInTime: new Date(NOW - 90 * DAY).toUTCString(), lastRefreshTime: new Date(NOW - days * DAY).toUTCString() } }], now, ROSTER); return [s.active7, s.active30]; };
        assert.deepEqual([used(7), used(7, NOW + 1000), used(30), used(30, NOW + 1000)], [[1, 1], [0, 1], [0, 1], [0, 0]]);
    });

    // Clock skew must never make a real member vanish from the count.
    test('a future sign-in timestamp counts as recent, not as an error', () => {
        const stats = summariseSignIns([user('a.one@myb-roster.local', -5)], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0, active7: 1, active30: 1 });
    });

    test('an empty or junk user list yields zeroes rather than throwing', () => {
        for (const bad of [[], null, undefined, 'nope', {}]) {
            assert.deepEqual(summariseSignIns(/** @type {any} */ (bad), NOW, ROSTER),
                             { total: 0, last7: 0, last30: 0, neverSignedIn: 0, active7: 0, active30: 0 });
        }
        assert.deepEqual(summariseSignIns([null, undefined], NOW, ROSTER),
                         { total: 0, last7: 0, last30: 0, neverSignedIn: 0, active7: 0, active30: 0 });
    });

    // Fail CLOSED on a missing allowlist: a visibly-wrong zero beats a plausible number counted from
    // an unknown population on a card whose whole claim is exactness.
    test('a missing or empty allowlist counts nothing rather than everything', () => {
        const users = [user('a.one@myb-roster.local', 1), user('b.two@myb-roster.local', null)];
        for (const list of [new Set(), null, undefined]) {
            assert.deepEqual(summariseSignIns(users, NOW, /** @type {any} */ (list)),
                             { total: 0, last7: 0, last30: 0, neverSignedIn: 0, active7: 0, active30: 0 });
        }
    });

    // last7 is by construction a subset of last30, and both of last30+never <= total. A future
    // refactor that broke the nesting would produce a card claiming more recent than total users.
    test('the counts stay internally consistent', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 0), user('b.two@myb-roster.local', 6),
            user('c.three@myb-roster.local', 29), user('d.four@myb-roster.local', 400),
            user('e.five@myb-roster.local', null),
        ], NOW, ROSTER);
        assert.ok(stats.last7 <= stats.last30, 'last7 must be a subset of last30');
        assert.ok(stats.last30 + stats.neverSignedIn <= stats.total, 'windows cannot exceed the total');
        assert.deepEqual(stats, { total: 5, last7: 2, last30: 3, neverSignedIn: 1, active7: 2, active30: 3 });
    });
});

// ── shouldNotifyAdmin — one push per burst, not one per name (v18.97) ───────────────────────────
// The per-member throttle bounds how often ONE person can ring the admin's phone. It does nothing
// about a caller walking the PUBLIC roster and filing one request per name, which produced one
// targeted push each (external review). Fifty buzzes is both the nuisance and the reason a genuine
// request would then be ignored.
// The timestamps are the other rows' `notifiedAt` — when a push was ACCEPTED — not their
// `requestedAt` (v21.85, external review): read as "another request arrived recently", a first push
// that failed silenced the next member's real request for the rest of the window. Which millis the
// endpoint hands this function is asserted in auth-endpoints.test.mjs, where the two meet.
describe('shouldNotifyAdmin', () => {
    const FIVE_MIN = 5 * 60 * 1000;
    const NOW = 1_700_000_000_000;

    // The burst case: the roster is public, so fifty valid names can be filed in seconds. The first
    // rings; the rest ride on it — and because the feature shares one notification tag carrying the
    // queue depth, that first push stays an accurate summary of the whole queue.
    test('notifies unless another push was accepted inside the window', () => {
        for (const [sent, want, why] of /** @type {[number[], boolean, string][]} */ ([
            [[], true, 'nobody else has been notified at all'],
            [[NOW - FIVE_MIN, NOW - 86_400_000], true, 'every other notification is older than the window'],
            [[NOW - 1000], false, 'another push was accepted inside the window'],
            [[NOW - (FIVE_MIN - 1)], false, 'another push was accepted just inside the window'],
            [[NOW - 86_400_000, NOW - 2000, NOW - 90_000_000], false, 'one recent notification among many old ones is enough to coalesce'],
            // A device clock ahead of the server must not silence the admin indefinitely.
            [[NOW + 600_000], true, 'a future timestamp never suppresses the notification'],
            [[NOW - FIVE_MIN], true, 'the window boundary is exclusive — exactly one window old notifies again'],
        ])) assert.equal(shouldNotifyAdmin(sent, NOW, FIVE_MIN), want, why);
    });

    // Fail OPEN throughout: a missed doorbell is worse than a duplicate one, and this must never be
    // the reason a locked-out member goes unnoticed.
    test('unreadable timestamps are not treated as evidence of a recent push', () => {
        for (const bad of [null, undefined, NaN, 0, -1, 'soon', {}]) {
            assert.equal(shouldNotifyAdmin([/** @type {any} */ (bad)], NOW, FIVE_MIN), true,
                `${String(bad)} should not suppress the notification`);
        }
    });

    test('a junk list yields a notification rather than throwing', () => {
        for (const bad of [null, undefined, 'nope', {}, 42]) {
            assert.equal(shouldNotifyAdmin(/** @type {any} */ (bad), NOW, FIVE_MIN), true);
        }
    });
});

// ── EQUAL START/END IS NOT A SHIFT (v20.39, whole-app audit §23/24) ─────────────────────────────
// Duration maths across this app treats end <= start as an OVERNIGHT WRAP — right for 22:00-06:00
// and catastrophic for 08:00-08:00, because the wrap turns a zero-length range into a TWENTY-FOUR
// HOUR one. Manual entry already refuses it. The AI roster path did not, and nothing downstream
// re-checked: the review table renders it as a fine time, an admin applies it, and the pay
// calculator later reads a 24-hour worked day.
// The correct result is NOT a silent correction — nobody knows what the cell really said — so it
// must become UNKNOWN and go to human review, like every other unreadable cell.
test('normaliseShift: equal start and end is never accepted as a worked shift — RDW on BOTH orderings too', () => {
    // RDW is overtime, so a 24-hour reading there is the most expensive version of the bug. The control — genuine
    // overnight and same-clock-hour ranges still read — is in the single-readings table above.
    for (const raw of ['08:00-08:00', '0800-0800', '8:00-8:00', '00:00-00:00', '23:59-23:59', 'RDW 08:00-08:00', '08:00-08:00 RDW', 'RDW 0800-0800']) {
        const out = normaliseShift(raw);
        assert.match(out, /^UNKNOWN\|/,
            `"${raw}" normalised to "${out}". Equal times are a zero-length range, and every ` +
            'duration helper in this app reads end <= start as an overnight wrap — so this would ' +
            'be paid as 24 hours. It must go to review, not be guessed at.');
    }
});

// ── A PHYSICALLY BLANK WEEKDAY, ALL THE WAY THROUGH THE PIPELINE (1 Sep 2026, external review) ──
// v22.19 established that a blank cell is an ANSWER on Sunday and a QUESTION every other day, and
// wrote that rule into `buildSafeEntries`. The rule was correct and unreachable: the prompt still
// told the model "a blank cell = RD" in three places, so an obedient model returned an explicit
// "RD" for a physically empty Wednesday and the fail-closed branch never ran: five blank weekdays,
// five explicit Rest Days, nothing warned. On the duplicate-sheet case — one person on a second
// roster who works only its Saturday — that is a second import proposing to overwrite the shifts
// the primary import just wrote.
// WHY THESE CASES AND NOT A UNIT TEST OF ONE FUNCTION. Every function involved was already correct
// in isolation; the defect was in what the pipeline was FED. So each case drives the real sequence
// the handler runs — buildSafeEntries → applyColumnScanCrossCheck → applySundayScanCorrections —
// and asserts on the days that come out of it.
//
// The DISOBEDIENT case is the one that matters. A prompt is a request, not a guarantee, and this
// whole finding is what it costs to let "the AI complied" be the safety mechanism. If only the
// obedient case were pinned, the suite would be asserting our own instructions back at us.
describe('a physically blank weekday never becomes a rest day', () => {
    const DATES = ['2026-08-30', '2026-08-31', '2026-09-01',
                   '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'];
    const HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const WEEKDAYS = DATES.slice(1, 6);          // Mon–Fri
    const [SUN, , , , , , SAT] = DATES;

    /** Drive the real server sequence, in the order index.js runs it. */
    function pipeline(parsedRow, colVals) {
        const safe = buildSafeEntries([{ memberName: 'S. Hoexample', ...parsedRow }], HEADERS, DATES);
        const columnScan = {};
        HEADERS.forEach((h, i) => { columnScan[h] = { 'S. Hoexample': colVals[i] }; });
        applyColumnScanCrossCheck(safe, columnScan, HEADERS, DATES);
        applySundayScanCorrections(safe, { 'S. Hoexample': colVals[0] }, true, DATES);
        return safe[0].shifts;
    }
    const unreadable = (shifts, dates) =>
        dates.filter(d => String(shifts[d]).startsWith('UNKNOWN|'));

    test('the model reports the blanks: every weekday goes to review, Sunday does not', () => {
        const shifts = pipeline(
            { Sun: 'BLANK', Mon: 'BLANK', Tue: 'BLANK', Wed: 'BLANK', Thu: 'BLANK', Fri: 'BLANK', Sat: '07:00-15:00' },
            ['BLANK', 'BLANK', 'BLANK', 'BLANK', 'BLANK', 'BLANK', '07:00-15:00']);
        assert.equal(unreadable(shifts, WEEKDAYS).length, 5,
            'a physically blank Mon–Fri must reach the admin, not be written as five Rest Days');
        assert.equal(shifts[SUN], 'RD',
            'Sunday is the uncontracted column — its blank IS the answer, and flooding it into '
            + 'review would put ~44 dismissable rows on every upload');
        assert.equal(shifts[SAT], '07:00-15:00', 'the one real duty must survive untouched');
    });

    // NO CASE HERE FOR "THE MODEL IGNORES THE INSTRUCTION". It was written, and it asserted a
    // cross-check since removed as unsound — see the note on `readMemberColumns` in
    // functions/roster-parse-helpers.js. The residual is real on the PDF path: if the model writes "RD"
    // for a physically empty weekday, nothing downstream can tell that from a printed RD, and the day
    // is imported as a rest day. (A grid read has no model to ignore anything: the empty cell itself is
    // the question — functions/roster-grid-read.js.) It is recorded in KNOWN_LIMITATIONS.md rather than
    // asserted here, because a test that pins today's shortfall as the expected answer is how this repo
    // ended up defending the ambiguous-commit defect for ten versions.

    test('a genuine printed rest-day week is left completely alone', () => {
        // The failure direction a hasty fix produces. Rest days are the commonest cell on the
        // roster; flagging them would make the review table useless and train the admin to skip it.
        const shifts = pipeline(
            { Sun: 'BLANK', Mon: 'RD', Tue: 'RD', Wed: '06:00-14:00', Thu: 'RD', Fri: 'RD', Sat: 'RD' },
            ['BLANK', 'RD', 'RD', '06:00-14:00', 'RD', 'RD', 'RD']);
        assert.deepEqual(unreadable(shifts, DATES), [],
            'printed rest days must not be flagged — the column scan agreed they were printed');
        assert.equal(shifts.Wed ?? shifts[DATES[3]], '06:00-14:00');
    });

    test('an absent Sunday COLUMN is still not a blank weekday problem', () => {
        // A Mon–Sat-only roster is a supported FORMAT, not a misread. Guarding this because the
        // v22.19 rule's first cut made Sunday's exemption depend on the column existing, which
        // would have put an unreadable Sunday on every member of every such upload.
        const H6 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const safe = buildSafeEntries(
            [{ memberName: 'S. Hoexample', Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            H6, DATES);
        assert.equal(safe[0].shifts[SUN], 'RD',
            'no Sunday column means not rostered on Sunday — not an unreadable cell');
    });

    test('isPhysicallyBlank treats "never mentioned" and "reported empty" as one fact', () => {
        // The two ways nothing arrives. Before the BLANK token they could not be told apart, which
        // is precisely why the day rule sat dead for six versions.
        for (const v of [undefined, null, '', '   ', 'BLANK', 'blank', ' Blank ', 'EMPTY', 'empty']) {
            assert.equal(isPhysicallyBlank(v), true, `expected ${JSON.stringify(v)} to read as empty`);
        }
        for (const v of ['RD', 'AL', '06:00-14:00', 'SPARE', 'OFF']) {
            assert.equal(isPhysicallyBlank(v), false,
                `${v} is printed text — treating it as empty would send real data to review`);
        }
    });

    test('a lone dash MEANS an empty cell — and a scan that wrote one answered about a mark (import-server-1, re-review R-A1)', () => {
        // The vocabulary calls a dash-only cell blank, so the row read gives it the day's blank
        // meaning, and so does the PDF grid (`printsNothing`, Nov 2026). Where a SCAN's dash is weighed
        // against an occupied cell it is not the "saw nothing" the grid can contradict.
        assert.equal(isBlankReading(' - '), true);
        assert.equal(isPhysicallyBlank(' - '), false);
        assert.equal(isPhysicallyBlank('–'), false);
        for (const t of ['', ' - ', '–', '—']) assert.equal(printsNothing(t), true, `${JSON.stringify(t)} prints nothing`);
        for (const t of ['--', 'RD', '- | CEA 1']) assert.equal(printsNothing(t), false, `${JSON.stringify(t)} is printed text`);
        const s = buildSafeEntries([{ memberName: 'S. Hoexample', Sun: '-', Mon: '-', Tue: 'EMPTY', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES)[0].shifts;
        assert.equal(s[SUN], 'RD', 'a dashed Sunday is the rest day a blank Sunday is');
        assert.match(s[DATES[1]], /^UNKNOWN\|no Monday cell was read/, 'a dashed Monday is the question a blank Monday is');
        assert.match(s[DATES[2]], /^UNKNOWN\|no Tuesday cell was read/, 'and so is one the model called EMPTY');
    });
});


// ── summariseAccountGaps ──────────────────────────────────────────────────────

/**
 * Organised by what each wrong answer COSTS: the two directions are not symmetrical, and only one is silent.
 * MISSING A REAL GAP is the shipped failure this function was written for: a new starter with no
 * account, a new manager with no claim, a leaver still able to sign in. Nothing errors, every other
 * screen shows them as fine, and it is found when somebody complains — weeks later, or never.
 * INVENTING ONE is the failure a hasty fix produces, and it is the one that kills the feature. The
 * strip this feeds disappears when clean, so its presence IS the signal; an item that is wrong, or
 * always there, costs the admin nothing to start ignoring — and then the real one is ignored with it.
 */
describe('summariseAccountGaps', () => {
    const CFG = {
        processMembers: ['G. Miller', 'S. Siexample', 'B. Toexample'],
        adminSet:    new Set(['G. Miller']),
        managerSet:  new Set(['S. Siexample']),
    };
    /** An account in exactly the state Set up accounts would leave it in. */
    const provisioned = (name, over = {}) => ({
        email: nameToEmail(name),
        displayName: name,
        disabled: false,
        customClaims: claimsForTier(name, CFG),
        ...over,
    });
    const allGood = () => CFG.processMembers.map(n => provisioned(n));

    describe('missing a real gap — silent, and nothing else in the app can see it', () => {
        test('a member with no account at all', () => {
            const users = allGood().filter(u => u.displayName !== 'B. Toexample');
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, [{ name: 'B. Toexample', why: 'no-account' }]);
        });

        test('a member whose account exists but is DISABLED', () => {
            // The returning-secondment case: still on the roster, cannot sign in, and the Account
            // status table renders their row exactly like everybody else's.
            const users = allGood().map(u => u.displayName === 'B. Toexample' ? { ...u, disabled: true } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toexample', why: 'disabled' }]);
        });

        test('a manager whose claim was never applied', () => {
            // Signs in, sees every page, and every write on somebody else's behalf permission-denies.
            const users = allGood().map(u =>
                u.displayName === 'S. Siexample' ? { ...u, customClaims: { name: 'S. Siexample', member: 'S. Siexample' } } : u);   // whole but for the tier, or the missing `member` is what trips it
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'S. Siexample', why: 'claims' }]);
        });

        test('a member DEMOTED in roster-data but still carrying the old claim', () => {
            const users = allGood().map(u =>
                u.displayName === 'B. Toexample' ? { ...u, customClaims: { name: 'B. Toexample', member: 'B. Toexample', manager: true } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toexample', why: 'claims' }]);
        });

        test('an account provisioned before `member` existed (v24.24)', () => {
            // Every account on the day that release ships looks exactly like this: `name` right,
            // `member` absent. The audit naming them is how the admin learns Set up accounts must
            // run before the rules can require `member` — without it, the strip is clean and the
            // second release would lock the whole station out.
            const users = allGood().map(u =>
                u.displayName === 'B. Toexample' ? { ...u, customClaims: { name: 'B. Toexample' } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toexample', why: 'claims' }]);
        });

        test('an account with NO claim at all is `unstamped`, not `claims` — Set up accounts takes it BACK', () => {
            // Registered from outside at a roster address, or created and never stamped. The press that
            // fixes `claims` re-stamps the account; for this one it resets the password to the surname,
            // ends every session and removes any other way in (`mustReclaim`), and the admin is the
            // person who has to tell the member — so the audit names it apart (sign-in audit).
            for (const customClaims of [undefined, null, {}]) {
                const users = allGood().map(u => u.displayName === 'B. Toexample' ? { ...u, customClaims } : u);
                assert.deepEqual(summariseAccountGaps(users, CFG).setUp, [{ name: 'B. Toexample', why: 'unstamped' }],
                    `customClaims ${JSON.stringify(customClaims)}`);
            }
        });

        test('a DISABLED account with no claim is `unstamped` too: the take-back comes first, as it does in Set up accounts', () => {
            const users = allGood().map(u => u.displayName === 'B. Toexample' ? { ...u, disabled: true, customClaims: {} } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp, [{ name: 'B. Toexample', why: 'unstamped' }]);
        });

        // TWO THAT SET UP ACCOUNTS REFUSES (review D3, Nov 2026). Both came back as `claims` — "wrong
        // permissions: press Set up accounts" — and the press only reported the refusal. Each now carries
        // the reason the button gives, asked in the button's order (functions/auth-endpoints.js).
        test('a `member` claim that names somebody else is `other-member` — the button will not adopt it', () => {
            const { claimedByAnotherMember } = require('./functions/member-identity.js');
            const claims = { name: 'B. Toexample', member: 'G. Miller' };
            assert.equal(claimedByAnotherMember({ email: nameToEmail('B. Toexample'), customClaims: claims }), 'G. Miller', 'premise: the button refuses it');
            const users = allGood().map(u => u.displayName === 'B. Toexample' ? { ...u, customClaims: claims } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toexample', why: 'other-member' }]);
        });

        test('a renamed member whose claim still derives this address is NOT `other-member`', () => {
            const users = allGood().map(u => u.displayName === 'B. Toexample'
                ? { ...u, customClaims: { ...u.customClaims, name: 'B Toexample', member: 'B Toexample' } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp, [{ name: 'B. Toexample', why: 'claims' }],
                'theirs under an older spelling: Set up accounts re-stamps it');
        });

        test('a leaver whose account is still enabled', () => {
            const users = [...allGood(), {
                email: 'b.khexample@myb-roster.local', displayName: 'B. Khexample', disabled: false,
                customClaims: { name: 'B. Khexample' },
            }];
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, []);
            assert.deepEqual(gaps.leavers, ['B. Khexample']);
        });

        test('a leaver who renamed the account after a current member is listed by its address', () => {
            const users = [...allGood(), {
                email: 'b.khexample@myb-roster.local', displayName: 'G. Miller', disabled: false, customClaims: {},
            }];
            assert.deepEqual(summariseAccountGaps(users, CFG).leavers, ['b.khexample@myb-roster.local'],
                'a name the account chose for itself, beside a current member\'s, would be read as that member');
        });

        test('several gaps of different kinds are all reported', () => {
            const users = [provisioned('G. Miller'), { ...provisioned('S. Siexample'), disabled: true }];
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, [
                { name: 'S. Siexample', why: 'disabled' },
                { name: 'B. Toexample',  why: 'no-account' },
            ]);
        });
    });

    describe('inventing a gap — loud, and it is how an exceptions index stops being read', () => {
        test('a fully provisioned roster reports nothing at all', () => {
            assert.deepEqual(summariseAccountGaps(allGood(), CFG), { setUp: [], leavers: [] });
        });

        test('an already-disabled leaver is NOT a gap — that is the finished state', () => {
            const users = [...allGood(), {
                email: 'x.gone@myb-roster.local', displayName: 'X. Gone', disabled: true,
                customClaims: {},
            }];
            assert.deepEqual(summariseAccountGaps(users, CFG).leavers, []);
        });

        test('a claim this app does not manage is ignored', () => {
            // An exact object comparison would report every account the day anything else — a
            // future feature, a console experiment — sets a claim of its own.
            const users = allGood().map(u => ({
                ...u, customClaims: { ...u.customClaims, somethingElse: true },
            }));
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp, []);
        });

        test('an account outside the app’s own email domain is neither a member nor a leaver', () => {
            const users = [...allGood(), {
                email: 'someone@gmail.com', displayName: 'Someone', disabled: false, customClaims: {},
            }];
            assert.deepEqual(summariseAccountGaps(users, CFG), { setUp: [], leavers: [] });
        });

        test('email case does not manufacture a missing account', () => {
            const users = allGood().map(u => ({ ...u, email: u.email.toUpperCase() }));
            // Asserting only that `setUp` is empty passes for the WRONG REASON: drop the
            // `toLowerCase()` and the domain filter rejects every row, so the function refuses and
            // returns an empty setUp having looked at nothing. Measured — that mutation survived the
            // first cut of this test. The whole object, and the absence of `refused`, is the assertion.
            assert.deepEqual(summariseAccountGaps(users, CFG), { setUp: [], leavers: [] });
        });

        test('an EMPTY account list refuses rather than reporting the whole roster', () => {
            // The one that matters most. A transient listUsers failure that yields an empty page
            // would otherwise say "3 members not fully set up" — right at the moment the data is
            // least trustworthy, and at maximum volume.
            const gaps = summariseAccountGaps([], CFG);
            assert.equal(gaps.refused, 'no-accounts-visible');
            assert.deepEqual(gaps.setUp, []);
            assert.deepEqual(gaps.leavers, []);
        });

        test('and so does a list holding no roster accounts at all', () => {
            const gaps = summariseAccountGaps(
                [{ email: 'someone@gmail.com', disabled: false }], CFG);
            assert.equal(gaps.refused, 'no-accounts-visible');
            assert.deepEqual(gaps.setUp, []);
        });

        test('a non-array users argument refuses, it does not throw', () => {
            assert.equal(summariseAccountGaps(undefined, CFG).refused, 'no-accounts-visible');
        });
    });

    describe('the two groups mean different buttons', () => {
        test('setUp and leavers are reported separately, never merged into one count', () => {
            // Grouping is BY REMEDY: everything in setUp is fixed by pressing Set up accounts;
            // leavers needs the separate, confirmed disable sweep. A single total would tell the
            // admin how many problems there are and not which button to press.
            const users = [provisioned('G. Miller'), provisioned('S. Siexample'), {
                email: 'b.khexample@myb-roster.local', displayName: 'B. Khexample', disabled: false,
                customClaims: {},
            }];
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, [{ name: 'B. Toexample', why: 'no-account' }]);
            assert.deepEqual(gaps.leavers, ['B. Khexample']);
        });
    });
});

// roster-import.md: "The log counts cells and never quotes one: beside a name and a date, an absence's code is its reason."
test('two reads that disagree are logged by member and day, never by what either read', (t) => {
    /** @type {string[]} */ const said = [];
    t.mock.method(console, 'warn', (/** @type {any[]} */ ...a) => { said.push(a.join(' ')); });
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], dates = buildWeekDates('2026-09-05');
    const week = (/** @type {string} */ mon, /** @type {string} */ tue) => ['RD', mon, tue, 'RD', 'RD', 'RD', 'RD'];
    const entries = [{ memberName: 'Q. Example', shifts: Object.fromEntries(week('RD', '06:00-14:00').map((v, i) => [dates[i], v])) }];
    applyColumnScanCrossCheck(entries, Object.fromEntries(week('OD', 'SC').map((v, i) => [days[i], { 'Q. Example': v }])), days, dates);
    assert.equal(entries[0].shifts[dates[1]], 'SICK', 'premise: the dropped absence is recorded');
    assert.match(entries[0].shifts[dates[2]], /^UNKNOWN\|/, 'premise: the other day is asked');
    assert.equal(said.length, 2, said.join('\n'));
    for (const line of said) assert.doesNotMatch(line, /SICK|absen|\bOD\b|\bSC\b|\d\d:\d\d/i, line);
});
