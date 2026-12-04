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
import { isCutoffDate, teamMembers, getBaseShift } from '../roster-data.js';
// Pure, like roster-data.js: the breaker the "consistently shifted read" block hands its rows to.
import { assessRosterAlignment } from '../roster-alignment.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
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
    isPhysicallyBlank,
    applyColumnScanCrossCheck,
    normaliseScanValue,
    parseStrictIsoDate,
    isPayCutoffDay,
    nameToEmail,
    nameToPassword,
    fileSignatureMatches,
} = require('./functions/roster-parse-helpers.js');
const { NOTIFICATION_FEATURES, buildPushPayload } = require('./functions/push-notices.js');
// The account rules, the reset-request queue's rules and the push transport guards left
// roster-parse-helpers.js for modules of their own (25 Nov 2026); their tests stayed here.
const {
    parseSetupActionFlags,
    resolveRosterAuthConfig,
    claimsForTier,
    computeOrphanLabels,
    summariseAccountGaps,
    summariseSignIns,
} = require('./functions/account-rules.js');
const { shouldRecordResetRequest, buildResetRequestNotice, shouldNotifyAdmin } = require('./functions/reset-request-rules.js');
const { shouldDeleteSubscription, isAllowedPushEndpoint } = require('./functions/push-guards.js');
const { applySundayScanCorrections, settleDisputedSundays } = require('./functions/roster-sunday-repair.js');
const { blankCellMeaning, isBlankReading, printsNothing } = require('./functions/cell-day-rules.js');
const { applyGeometryWitness } = require('./functions/roster-geometry.js');

// ── fileSignatureMatches ──────────────────────────────────────────────────────

describe('fileSignatureMatches', () => {
    const pdf  = Buffer.from('%PDF-1.7\n%âãÏÓ\n', 'binary');
    const docx = Buffer.from([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00]); // ZIP local-file header

    test('accepts real PDF bytes claimed as pdf', () => assert.equal(fileSignatureMatches(pdf, 'pdf'), true));
    test('accepts real DOCX (ZIP) bytes claimed as docx', () => assert.equal(fileSignatureMatches(docx, 'docx'), true));
    test('rejects PDF bytes claimed as docx', () => assert.equal(fileSignatureMatches(pdf, 'docx'), false));
    test('rejects DOCX bytes claimed as pdf', () => assert.equal(fileSignatureMatches(docx, 'pdf'), false));
    test('rejects an empty buffer', () => assert.equal(fileSignatureMatches(Buffer.alloc(0), 'pdf'), false));
    test('rejects a too-short buffer', () => assert.equal(fileSignatureMatches(Buffer.from([0x25, 0x50]), 'pdf'), false));
    test('rejects random bytes', () => assert.equal(fileSignatureMatches(Buffer.from([0, 1, 2, 3, 4]), 'pdf'), false));
    test('rejects null / undefined', () => {
        assert.equal(fileSignatureMatches(null, 'pdf'), false);
        assert.equal(fileSignatureMatches(undefined, 'docx'), false);
    });
    test('rejects an unknown fileType', () => assert.equal(fileSignatureMatches(pdf, 'txt'), false));
});

// ── normaliseShift ────────────────────────────────────────────────────────────

describe('normaliseShift', () => {
    test('already-formatted time passes through', () => {
        assert.equal(normaliseShift('05:30-11:30'), '05:30-11:30');
    });
    test('raw digits without separators', () => {
        assert.equal(normaliseShift('0530-1130'), '05:30-11:30');
    });
    test('dot separators in time', () => {
        assert.equal(normaliseShift('05.30-11.30'), '05:30-11:30');
    });
    test('space between start and end time', () => {
        assert.equal(normaliseShift('05:30 11:30'), '05:30-11:30');
    });
    test('en-dash separator', () => {
        assert.equal(normaliseShift('05:30–11:30'), '05:30-11:30');
    });
    test('RD passes through', () => {
        assert.equal(normaliseShift('RD'), 'RD');
    });
    test('AL passes through', () => {
        assert.equal(normaliseShift('AL'), 'AL');
    });
    test('SPARE passes through', () => {
        assert.equal(normaliseShift('SPARE'), 'SPARE');
    });
    test('SP normalised to SPARE', () => {
        assert.equal(normaliseShift('SP'), 'SPARE');
    });
    test('punctuated paper-roster codes strip to canonical (v16.83)', () => {
        assert.equal(normaliseShift('A/L'),  'AL');
        assert.equal(normaliseShift('A.L.'), 'AL');
        assert.equal(normaliseShift('R.D.'), 'RD');
        assert.equal(normaliseShift('S.P.'), 'SPARE');
        assert.equal(normaliseShift('S/P'),  'SPARE');
    });
    test('SICK passes through', () => {
        assert.equal(normaliseShift('SICK'), 'SICK');
    });
    test('OFF passes through', () => {
        assert.equal(normaliseShift('OFF'), 'OFF');
    });
    test('plain RDW sentinel passes through', () => {
        assert.equal(normaliseShift('RDW'), 'RDW');
    });
    test('RDW with colon-formatted time → pipe encoding', () => {
        assert.equal(normaliseShift('RDW 14:30-22:00'), 'RDW|14:30-22:00');
    });
    test('RDW with raw digit time → pipe encoding', () => {
        assert.equal(normaliseShift('RDW 1430-2200'), 'RDW|14:30-22:00');
    });
    test('time-FIRST RDW (paper-roster order) → pipe encoding, RDW not dropped', () => {
        assert.equal(normaliseShift('14:30-22:00 RDW'), 'RDW|14:30-22:00');
        assert.equal(normaliseShift('1430-2200 RDW'), 'RDW|14:30-22:00');
    });
    test('a bare time (no RDW) does NOT get RDW-encoded', () => {
        assert.equal(normaliseShift('14:30-22:00'), '14:30-22:00');
    });
    test('time-first RDW with a TRAILING annotation keeps RDW (not dropped to a plain shift)', () => {
        // "06:00-12:00 RDW GER": the anchored rdwMatch rejects the trailing " GER", so it fell to
        // the leading-time extractor and returned a PLAIN shift, silently losing the RDW overtime
        // marker → the day was saved as normal pay (v16.19 pay-loss fix).
        assert.equal(normaliseShift('06:00-12:00 RDW GER'), 'RDW|06:00-12:00');
        assert.equal(normaliseShift('0600-1200 GER RDW'), 'RDW|06:00-12:00');
    });
    test('a leading time with a NON-RDW annotation stays a plain shift', () => {
        assert.equal(normaliseShift('06:00-12:00 GER'), '06:00-12:00');
    });
    test('a trailing word merely CONTAINING "rdw" as a substring does NOT force an RDW encode', () => {
        // \bRDW\b is word-boundaried, so "HARDWARE" (…hARDWare…) must not trigger the RDW branch.
        assert.equal(normaliseShift('06:00-12:00 HARDWARE FAULT'), '06:00-12:00');
    });
    test('lowercase input normalised', () => {
        assert.equal(normaliseShift('al'), 'AL');
    });
    test('empty string → RD', () => {
        assert.equal(normaliseShift(''), 'RD');
    });
    test('non-string input → RD', () => {
        assert.equal(normaliseShift(null), 'RD');
        assert.equal(normaliseShift(undefined), 'RD');
        assert.equal(normaliseShift(42), 'RD');
    });
    test('garbage string → UNKNOWN sentinel (flagged for review, not silently RD)', () => {
        // A non-empty value normaliseShift can't parse is NOT defaulted to RD — when the base is
        // also RD that would classify as MATCH and silently drop a real shift. It's flagged UNKNOWN
        // so the review surfaces it (skip-only, never written). The raw text rides along for display.
        assert.equal(normaliseShift('XYZZY'), 'UNKNOWN|XYZZY');
    });
    test('valid leading time with a trailing code → extracts the time (not silently dropped to RD)', () => {
        assert.equal(normaliseShift('06:00-12:00 GER'), '06:00-12:00');
        assert.equal(normaliseShift('0600-1200 CEA16'), '06:00-12:00');
    });
    // TWO TIME RANGES ARE NOT A TIME AND A NOTE (external review of v26.67): "06:00-10:00 / 14:00-18:00" came back as
    // 06:00-10:00, four worked hours gone with nothing on the review to say so. The whole cell goes to review instead —
    // in every spelling a second range takes — while an ordinary note is still read past.
    test('a second time range sends the whole cell to review — never the first range alone', () => {
        const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
        for (const cell of ['06:00-10:00 / 14:00-18:00', '06:00-10:00 14:00-18:00', '0600-1000/1400-1800', '06:00-10:00 RDW 14:00-18:00',
            // …and joined by whatever the roster happened to print (external review of v26.69)
            '06:00-10:00 / 14:00 to 18:00', '06:00-10:00 / 14:00—18:00', '06:00-10:00 & 14.00 till 18.00', '06:00-10:00 + 600 / 1000']) {
            const got = quiet(() => normaliseShift(cell));
            assert.match(got, /^UNKNOWN\|two times in one cell \(.+\) — check the PDF$/, `${cell} → ${got}`);
            assert.ok(got.includes(cell.toUpperCase().slice(0, 11)), 'the cell is shown as it was printed');
        }
        assert.equal(normaliseShift('06:00-12:00 GER'), '06:00-12:00', 'a note is still read past');
        assert.equal(normaliseShift('06:00-12:00 RDW GER'), 'RDW|06:00-12:00');
        assert.equal(normaliseShift('06:00-12:00 CEA 10'), '06:00-12:00', "a duty code's number is not a time");
        assert.equal(normaliseShift('0600-1200 CEA16'), '06:00-12:00');
    });
    // …AND A CELL HOLDING ONLY A LINE IS NOT A BLANK (same review): `|` on a Monday was answered RD, a rest day out of a
    // mark nobody read — on a member whose base is a rest day, a MATCH nobody would see.
    test('a cell of only pipes goes to review — never a rest day', () => {
        const quiet = (/** @type {() => any} */ fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };
        for (const cell of ['|', '||', ' | ', '| |']) {
            assert.equal(quiet(() => normaliseShift(cell)), 'UNKNOWN|only a line was read in this cell — check the PDF', JSON.stringify(cell));
        }
    });
    test('trailing content after an OUT-OF-RANGE leading time → UNKNOWN (surfaced, not silent RD)', () => {
        assert.equal(normaliseShift('29:00-12:00 GER'), 'UNKNOWN|29:00-12:00 GER');
    });
    test('night shift time', () => {
        assert.equal(normaliseShift('22:00-06:00'), '22:00-06:00');
    });
    test('boundary clock values accepted (00:00 and 23:59)', () => {
        assert.equal(normaliseShift('00:00-23:59'), '00:00-23:59');
    });
    test('out-of-range hours/minutes → UNKNOWN (surfaced, not a bogus shift nor a silent RD)', () => {
        assert.equal(normaliseShift('29:75-88:90'), 'UNKNOWN|29:75-88:90');
    });
    test('out-of-range hour only → UNKNOWN', () => {
        assert.equal(normaliseShift('24:00-10:00'), 'UNKNOWN|24:00-10:00');
    });
    test('out-of-range minute only → UNKNOWN', () => {
        assert.equal(normaliseShift('06:60-10:00'), 'UNKNOWN|06:60-10:00');
    });
    test('RDW with out-of-range time → UNKNOWN (surfaced, not a bogus shift)', () => {
        assert.equal(normaliseShift('RDW 25:00-30:00'), 'UNKNOWN|RDW 25:00-30:00');
    });
    test('whitespace-only string → RD (genuinely blank, not flagged)', () => {
        assert.equal(normaliseShift('   '), 'RD');
    });
    test('paid-absence codes HA (hospital appointment), OD, ML (maternity leave), CL (compassionate leave) → SICK, case-insensitive, never UNKNOWN', () => {
        assert.equal(normaliseShift('HA'), 'SICK');
        assert.equal(normaliseShift('OD'), 'SICK');
        assert.equal(normaliseShift('ML'), 'SICK');   // maternity leave
        assert.equal(normaliseShift('CL'), 'SICK');
        assert.equal(normaliseShift('ha'), 'SICK');
        assert.equal(normaliseShift('od'), 'SICK');
        assert.equal(normaliseShift('ml'), 'SICK');
        assert.equal(normaliseShift('cl'), 'SICK');
        assert.equal(normaliseShift('M.L'), 'SICK');  // punctuated paper-roster form
        assert.equal(normaliseShift('C/L'), 'SICK');
        assert.equal(normaliseShift('C.L.'), 'SICK');
    });

    // ── THE CODE LIST IS NOT WHY AN ABSENCE ARRIVES AS A REST DAY ──────────────────────────────
    //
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
    test('raw sick code SC and punctuated absence forms → SICK (v16.68 hardening)', () => {
        // The prompt tells the AI to return SICK for these, but a raw echo must still map —
        // otherwise a genuine absence surfaces as an UNREADABLE cell instead of Absent.
        assert.equal(normaliseShift('SC'), 'SICK');
        assert.equal(normaliseShift('sc'), 'SICK');
        // Punctuated paper-roster forms.
        assert.equal(normaliseShift('O.D.'), 'SICK');
        assert.equal(normaliseShift('O/D'), 'SICK');
        assert.equal(normaliseShift('H.A'), 'SICK');
        // Dot-stripping must NOT swallow dotted time forms (existing behaviour preserved).
        assert.equal(normaliseShift('05.30-11.30'), '05:30-11:30');
    });
    test('SN is a REST DAY, not an absence — it is sick on a day not booked to work (v22.53)', () => {
        // SC and SN are not synonyms and the paper roster distinguishes them deliberately. Read as
        // 'SICK' from v15.45 to v22.53, which was invisible wherever the base roster also said rest
        // (the client rewrote it to RD anyway) and wrong exactly where it mattered — an SN against
        // a base WORKED shift wrote Absent onto a day the roster office had marked as not booked.
        assert.equal(normaliseShift('SN'), 'RD');
        assert.equal(normaliseShift('sn'), 'RD');
        assert.equal(normaliseShift('S/N'), 'RD');   // punctuated paper-roster forms
        assert.equal(normaliseShift('S.N.'), 'RD');
        // The distinction is the point: the two codes must NOT collapse back together.
        assert.notEqual(normaliseShift('SN'), normaliseShift('SC'));
    });
    test('training words → TRG (case-insensitive, all aliases)', () => {
        assert.equal(normaliseShift('TRG'), 'TRG');
        assert.equal(normaliseShift('Training'), 'TRG');
        assert.equal(normaliseShift('TRAIN'), 'TRG');
        assert.equal(normaliseShift('trg'), 'TRG');
    });
    test('induction words → IND', () => {
        assert.equal(normaliseShift('Induction'), 'IND');
        assert.equal(normaliseShift('IND'), 'IND');
    });
    test('assessment words → ASSESS', () => {
        assert.equal(normaliseShift('Assess'), 'ASSESS');
        assert.equal(normaliseShift('Assessment'), 'ASSESS');
        assert.equal(normaliseShift('ASSESSMENTS'), 'ASSESS');
    });
    test('team day words → TEAM (the one multi-word roster label; "Team Day")', () => {
        assert.equal(normaliseShift('Team Day'), 'TEAM');
        assert.equal(normaliseShift('TEAM DAY'), 'TEAM');
        assert.equal(normaliseShift('team day'), 'TEAM');
        assert.equal(normaliseShift('Team'), 'TEAM');
        assert.equal(normaliseShift('Team  Day'), 'TEAM');   // OCR double-space tolerated
    });
    test('union course words → UNION (multi-word roster label; "Union course")', () => {
        assert.equal(normaliseShift('Union course'), 'UNION');
        assert.equal(normaliseShift('UNION COURSE'), 'UNION');
        assert.equal(normaliseShift('union course'), 'UNION');
        assert.equal(normaliseShift('Union'), 'UNION');
        assert.equal(normaliseShift('Union  course'), 'UNION');   // OCR double-space tolerated
        assert.equal(normaliseShift('Union course RDW'), 'UNION RDW');
        assert.equal(normaliseShift('RDW Union course'), 'UNION RDW');
    });
    test('meeting words → MEET (roster code "MTG"; also "MEETING")', () => {
        assert.equal(normaliseShift('MTG'), 'MEET');
        assert.equal(normaliseShift('mtg'), 'MEET');
        assert.equal(normaliseShift('Meeting'), 'MEET');
        assert.equal(normaliseShift('MEETING'), 'MEET');
        assert.equal(normaliseShift('Meetings'), 'MEET');
        assert.equal(normaliseShift('MTG RDW'), 'MEET RDW');
        assert.equal(normaliseShift('RDW MTG'), 'MEET RDW');
    });
    // ── A MEETING IS ALWAYS A MEETING (owner, 6 Nov 2026; v25.38) ───────────────────────────────
    test('the sentinel MEET is its own alias — it is what the prompt asks the model to return', () => {
        // The prompt says `MTG or MEETING = Meeting day. Return "MEET"`, and until v25.38 this
        // function knew MTG and MEETING but not MEET — so every meeting an obedient model returned
        // reached the review as an unreadable cell.
        assert.equal(normaliseShift('MEET'), 'MEET');
        assert.equal(normaliseShift('meet'), 'MEET');
        assert.equal(normaliseShift('MEET RDW'), 'MEET RDW');
        assert.equal(normaliseShift('RDW MEET'), 'MEET RDW');
    });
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
    test('only the whole word is a meeting, and an ordinary annotated shift is untouched', () => {
        const warn = console.warn; console.warn = () => {};
        try {
            for (const raw of ['MEETS', 'MTGX 10:00-12:00', 'XMTG']) assert.ok(normaliseShift(raw).startsWith('UNKNOWN|'), raw);
            assert.equal(normaliseShift('06:00-12:00 GER'), '06:00-12:00');
            assert.equal(normaliseShift('06:00-12:00 RDW GER'), 'RDW|06:00-12:00');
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
    test('training/team rest-day marker preserved, either order → canonical "FLAVOUR RDW"', () => {
        assert.equal(normaliseShift('TRG RDW'), 'TRG RDW');
        assert.equal(normaliseShift('Training RDW'), 'TRG RDW');
        assert.equal(normaliseShift('RDW TRG'), 'TRG RDW');
        assert.equal(normaliseShift('IND RDW'), 'IND RDW');
        assert.equal(normaliseShift('ASSESS RDW'), 'ASSESS RDW');
        assert.equal(normaliseShift('Team Day RDW'), 'TEAM RDW');
        assert.equal(normaliseShift('RDW Team Day'), 'TEAM RDW');
    });
    test('training/team values never become UNKNOWN (they were UNREADABLE before v15.34)', () => {
        for (const v of ['TRG', 'Training', 'Induction', 'Assessment', 'TRG RDW', 'Team Day', 'TEAM', 'Union course', 'UNION', 'MTG', 'Meeting']) {
            assert.ok(!normaliseShift(v).startsWith('UNKNOWN|'), v);
        }
    });
    test('a TIMED training cell is unexpected (roster never sets times) → UNKNOWN, surfaced for review', () => {
        assert.equal(normaliseShift('TRG 08:00-16:00'), 'UNKNOWN|TRG 08:00-16:00');
    });
    test('…and so is one written TIME FIRST — never a plain shift with the day\'s code thrown away', () => {
        // Until Dec 2026 only a meeting was kept out of the trailing-content path, so "06:00-14:00 TRG"
        // came back as a bare 06:00–14:00 shift, the training day gone with nothing on the review to
        // say so, while "TRG 06:00-14:00" went to review. Every Other-family word, in either order.
        const warn = console.warn; console.warn = () => {};
        try {
            for (const raw of ['06:00-14:00 TRG', '06:00-14:00 Training', '0600-1400 TRAIN', '06:00-14:00 IND',
                               '06:00-14:00 Induction', '06:00-14:00 ASSESS', '06:00-14:00 Assessment',
                               '06:00-14:00 TEAM', '06:00-14:00 Team Day', '06:00-14:00 UNION',
                               '06:00-14:00 Union course', '06:00-14:00 RDW TRG', '06:00-14:00 TRG CEA 3']) {
                assert.equal(normaliseShift(raw), `UNKNOWN|${raw.toUpperCase()}`, raw);
            }
            // An ordinary annotation is still read past, and a word merely CONTAINING a code is not one.
            assert.equal(normaliseShift('06:00-12:00 GER'), '06:00-12:00');
            assert.equal(normaliseShift('06:00-12:00 CEA 10'), '06:00-12:00');
            assert.equal(normaliseShift('06:00-12:00 INDUSTRY'), '06:00-12:00');
        } finally { console.warn = warn; }
    });
    test('an unknown word with an RDW marker is still UNKNOWN (not swallowed by the training grammar)', () => {
        assert.equal(normaliseShift('XYZ RDW'), 'UNKNOWN|XYZ RDW');
    });
    test('bare RDW is unaffected by the training grammar (still the review sentinel)', () => {
        assert.equal(normaliseShift('RDW'), 'RDW');
    });
    test('UNKNOWN sentinel strips pipe chars from the raw text (so PREFIX|value stays decodable)', () => {
        assert.equal(normaliseShift('A|B|C'), 'UNKNOWN|A B C');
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
            assert.equal(normaliseShift('06:00-12:00 hospital appt'), '06:00-12:00');
            assert.equal(normaliseShift('06:00-12:00 RDW hospital appt'), 'RDW|06:00-12:00');
            assert.equal(normaliseShift('compassionate'), 'UNKNOWN|COMPASSIONATE', 'the review still shows what was read');
        } finally { console.warn = real; }
        assert.equal(lines.length, 3, 'each still says what was done');
        for (const line of lines) assert.doesNotMatch(line, /hospital|compassionate/i, `the log quoted the cell: ${line}`);
    });
});

// ── functions/roster-other-days.js — the server's half of the Other-family grammar (v25.38) ─────

describe('roster-other-days.js — the server reads the flavours the client draws', () => {
    const { OTHER_DAY_ALIASES, readOtherDayCell, namesMeeting, namesOtherDay } = require('./functions/roster-other-days.js');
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

    test('namesMeeting finds the whole word, and only the meeting words', () => {
        for (const s of ['MTG', '06:00-12:00 MTG CEA 3', 'MEET RDW', 'MEETING', 'MEETINGS']) assert.ok(namesMeeting(s), s);
        for (const s of ['MEETS', 'XMTG', 'TRG', 'TEAM DAY', '06:00-12:00 GER']) assert.ok(!namesMeeting(s), s);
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
    test('returns 7 dates', () => {
        const dates = buildWeekDates('2026-04-04');
        assert.equal(dates.length, 7);
    });
    test('first date is the Sunday before weekEnding', () => {
        const dates = buildWeekDates('2026-04-04'); // Saturday
        assert.equal(dates[0], '2026-03-29'); // Sunday
    });
    test('last date equals weekEnding', () => {
        const dates = buildWeekDates('2026-04-04');
        assert.equal(dates[6], '2026-04-04');
    });
    test('dates are consecutive', () => {
        const dates = buildWeekDates('2026-04-04');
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
});

// ── extractAIJson ─────────────────────────────────────────────────────────────

describe('extractAIJson', () => {
    test('clean JSON parses correctly', () => {
        const result = extractAIJson('{"foo": "bar"}');
        assert.deepEqual(result, { foo: 'bar' });
    });
    test('JSON with preamble text', () => {
        const result = extractAIJson('Here is the output:\n{"foo": "bar"}');
        assert.deepEqual(result, { foo: 'bar' });
    });
    test('JSON with trailing text', () => {
        const result = extractAIJson('{"foo": "bar"}\nDone.');
        assert.deepEqual(result, { foo: 'bar' });
    });
    test('JSON wrapped in markdown fences', () => {
        const result = extractAIJson('```json\n{"foo": "bar"}\n```');
        assert.deepEqual(result, { foo: 'bar' });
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
    // The GEOMETRY-path prompt asks for `{ parsed }` alone (no columnHeaders — there was no table to
    // read them off), so a shape test that required both returned the preamble's `{}` and the upload
    // failed as "an unexpected format". The caller still requires columnHeaders on the legacy path.
    test('finds the geometry-path payload ({ parsed } only) past a valid-JSON preamble literal', () => {
        const real = '{"parsed": [{"memberName": "X. Test", "Sunday": "BLANK"}]}';
        assert.deepEqual(extractAIJson('Empty cells are {} in the source.\n' + real),
            { parsed: [{ memberName: 'X. Test', Sunday: 'BLANK' }] });
    });
    test('the full legacy shape still wins over an earlier { parsed }-only span', () => {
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

    test('of two { parsed } answers the FIRST is taken, as the first full-shape answer is', () => {
        // One rule for both shapes: the first span that is the payload. A reply giving two is a model
        // ignoring "return ONLY valid JSON", and neither is preferred for being later.
        const two = 'One: {"parsed": [{"memberName": "A. Person"}]} Two: {"parsed": [{"memberName": "B. Example"}]}';
        assert.deepEqual(extractAIJson(two), { parsed: [{ memberName: 'A. Person' }] });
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
    test('sun → 0', () => assert.equal(HEADER_TO_INDEX['sun'], 0));
    test('sunday → 0', () => assert.equal(HEADER_TO_INDEX['sunday'], 0));
    test('mon → 1', () => assert.equal(HEADER_TO_INDEX['mon'], 1));
    test('saturday → 6', () => assert.equal(HEADER_TO_INDEX['saturday'], 6));
    test('thurs → 4', () => assert.equal(HEADER_TO_INDEX['thurs'], 4));
});

// ── headerToDayIndex (shared header→index resolver for the 3 parse layers) ──────

describe('headerToDayIndex', () => {
    test('trims and lowercases before lookup', () => {
        assert.equal(headerToDayIndex('  Sun '), 0);
        assert.equal(headerToDayIndex('TUESDAY'), 2);
    });
    test('3-char fallback resolves a long form not in the alias map', () => {
        // "thursd" isn't a key; slice(0,3) = "thu" → 4.
        assert.equal(headerToDayIndex('Thursd'), 4);
    });
    test('exact alias keys resolve directly', () => {
        assert.equal(headerToDayIndex('weds'), 3);
        assert.equal(headerToDayIndex('saturday'), 6);
    });
    test('unrecognised header → undefined', () => {
        assert.equal(headerToDayIndex('Payday'), undefined);
        assert.equal(headerToDayIndex(''), undefined);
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

    test('full week maps correctly', () => {
        const { columnDates, error } = mapColumnHeadersToDates(
            ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DATES,
        );
        assert.equal(error, null);
        assert.deepEqual(columnDates, DATES);
    });
    test('Mon–Sat only (no Sunday)', () => {
        const { columnDates, error } = mapColumnHeadersToDates(
            ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DATES,
        );
        assert.equal(error, null);
        assert.deepEqual(columnDates, DATES.slice(1));
    });
    test('long-form header names', () => {
        const { columnDates, error } = mapColumnHeadersToDates(
            ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], DATES,
        );
        assert.equal(error, null);
        assert.deepEqual(columnDates, DATES);
    });
    test('mixed abbreviations', () => {
        const { columnDates, error } = mapColumnHeadersToDates(
            ['Sun', 'Mon', 'Tues', 'Weds', 'Thurs', 'Fri', 'Sat'], DATES,
        );
        assert.equal(error, null);
        assert.deepEqual(columnDates, DATES);
    });
    test('unrecognised header returns error', () => {
        const { columnDates, error } = mapColumnHeadersToDates(['Sun', 'Xyz'], DATES);
        assert.notEqual(error, null);
        assert.equal(columnDates, null);
        assert.match(error, /unrecognised/i);
    });
    test('duplicate headers return error', () => {
        const { columnDates, error } = mapColumnHeadersToDates(
            ['Mon', 'Mon', 'Wed', 'Thu', 'Fri', 'Sat'], DATES,
        );
        assert.notEqual(error, null);
        assert.equal(columnDates, null);
        assert.match(error, /duplicate/i);
    });
    test('case-insensitive matching', () => {
        const { error } = mapColumnHeadersToDates(['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], DATES);
        assert.equal(error, null);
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
    //
    // The owner's ruling, 6 Nov 2026: "NA and NS should be treated as rest days on the roster
    // uploader", Sundays included. NA had been an absence Monday to Saturday (v24.22) and, before
    // that, a question (v24.20) — and each earlier rule differed precisely BY DAY, so these pin the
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
            [{ memberName: 'L. Springer', Mon: '0530-1130', Sun: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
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
    });
    // Named "missing key defaults to RD" until the test audit (7 Nov 2026) — the rule before v22.19.
    // Only a SUNDAY does now; the full rule is pinned in the "MISSING CELLS" block further down.
    test('a missing SUNDAY key defaults to RD — a missing weekday does not', () => {
        const entries = buildSafeEntries(
            [{ memberName: 'N. Tuck', Mon: 'AL' }], // all other days omitted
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
            [{ memberName: 'A. Hared', Sun: 'RD', Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES,
        );
        assert.equal(Object.keys(entries[0].shifts).length, 7);
    });
    // ── "the model said empty" vs "the model said nothing" (v22.30) ─────────────────────────
    //
    // These are different facts and only one is evidence. The prompt has required a key for every
    // column header since v22.25 — "A blank cell = BLANK. Write the key, then write BLANK. Do not
    // skip it." — so an ABSENT key means the model disobeyed, which is a signal about the READ,
    // not about the member. On Sunday both still resolve to RD, so the difference is invisible in
    // the review (every member's base Sunday is RD, so RD-vs-RD raises no row) and the warning is
    // the only place it can surface. It did not: both logged "no cell read for [Sun]", including
    // the case where the cell WAS read and reported empty, so the compliance rate that would
    // settle whether an absent Sunday key should go to review was not measurable.
    //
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
    test('Case A: sundayScan=RD also triggers it', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        assert.deepEqual(applySundayScanCorrections(entries, { 'G. Miller': 'RD' }, true, DATES), ['G. Miller']);
    });
    test('Case A: sundayScan=OFF — the rest code the CES and bilingual sheets print — triggers it too', () => {
        // Left out of the rest codes until v25.06, so a slid CES or bilingual week was taken at face value here.
        for (const off of ['OFF', 'Off']) {
            const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
            assert.deepEqual(applySundayScanCorrections(entries, { 'G. Miller': off }, true, DATES), ['G. Miller'], off);
        }
    });
    test('Case B: sundayScan has RDW but parsed has plain time → adds RDW prefix', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        applySundayScanCorrections(entries, { 'G. Miller': 'RDW 06:00-14:00' }, true, DATES);
        assert.equal(entries[0].shifts[SUN_DATE], 'RDW|06:00-14:00');
    });
    test('no change when sundayScan and parsed agree (plain time)', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        applySundayScanCorrections(entries, { 'G. Miller': '06:00-14:00' }, true, DATES);
        assert.equal(entries[0].shifts[SUN_DATE], '06:00-14:00');
    });
    test('no change when no Sunday column', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        applySundayScanCorrections(entries, { 'G. Miller': 'blank' }, false, DATES);
        assert.equal(entries[0].shifts[SUN_DATE], '06:00-14:00');
    });
    test('no change when member not in sundayScan', () => {
        const entries = [{ memberName: 'G. Miller', shifts: { [SUN_DATE]: '06:00-14:00' } }];
        applySundayScanCorrections(entries, { 'L. Springer': 'blank' }, true, DATES);
        assert.equal(entries[0].shifts[SUN_DATE], '06:00-14:00');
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
    // These fixtures used `'RD'`, its pre-v22.25 shape, until a printed rest Saturday stopped counting
    // as empty (6 Nov 2026 review — the test after the AL/SPARE one).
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
});

// ── Case A on the blank contract the model has used since v22.25 ─────────────────────────────
//
// The fixtures above hand the repair a Saturday of 'RD', which is what the model's EMPTY trailing
// slot looked like before v22.25. Since then it reports that slot as "BLANK", and buildSafeEntries
// turns a blank Saturday into the "no Saturday cell was read" question — so the clean-repair test
// (`Saturday === 'RD'`) never matched a real left-shift again, and every one took the partial branch.
// These drive the real sequence the handler runs, from the model's own shape.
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
        quiet(() => settleDisputedSundays(safe, disputed, st, DATES));
        assert.match(safe[0].shifts[DATES[0]], /^UNKNOWN\|/);
    });

    test('with no witness, a disputed Sunday goes to review rather than being written either way', () => {
        const safe = read({ ...DRIFTED, Sat: '10:00-18:00' });
        const disputed = quiet(() => applySundayScanCorrections(safe, { 'X. Test': 'BLANK' }, true, DATES));
        const st = applyGeometryWitness(safe, { available: false, rows: [] }, DATES);
        quiet(() => settleDisputedSundays(safe, disputed, st, DATES));
        assert.match(safe[0].shifts[DATES[0]], /^UNKNOWN\|06:00-14:00 was read/);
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
//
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

// ── isPayCutoffDay ────────────────────────────────────────────────────────────

// ── THE FAILURE THE THREE CHANNELS CANNOT SEE ───────────────────────────────────────────────
//
// The row read, `sundayScan` and `columnScan` all come from ONE model call looking at ONE PDF.
// They are not independent evidence. When the model visually collapses the blank Sunday cell and
// repeats that positional mistake in all three, every server-side check AGREES with the wrong
// answer and the shifted week survives untouched.
//
// This block does not assert that the server repairs the shift — it CANNOT, and that is the
// finding. What it pins is that the server does not pretend otherwise, and that it leaves the
// evidence the CLIENT's circuit breaker needs intact.
//
// ── WHAT v22.19 CHANGED, AND WHY THIS BLOCK WAS PART OF THE PROBLEM ─────────────────────────
//
// v22.16 added `flagUnmarkedSundayTimes`, on the premise that a genuinely worked Sunday carries an
// RDW marker on the paper roster. **Three real rosters disproved it**: 21 worked Sundays across
// the CEA, Supervisor and Dispatch sheets, not one marked, while all 10 RDW markers sit on Mon–Sat.
// RDW means a REST DAY being worked; Sunday is uncontracted, so its work is inherently overtime and
// the sheet never labels it. The rule is gone.
//
// Two things about how this file failed to catch that are worth keeping:
//
//   · **Its `columnScan` fixture was the wrong shape.** Production indexes `columnScan[day][member]`;
//     the fixture was `{member: {day: …}}`, so `columnScan['Sun']` was undefined, the cross-check
//     found no signal for anybody, and the test named "all three channels agreeing" was in fact
//     exercising two. Fixed below, and `colScanOf` builds it so a third shape cannot appear.
//   · **The removed rule DISARMED the circuit breaker it was written to serve.** `detectShiftedRow`
//     ignores UNKNOWN cells, and on a left-shifted row the Sunday cell holds Monday's real value —
//     which is a MATCH at offset +1, i.e. the single strongest piece of drift evidence in the row.
//     Flagging it to UNKNOWN deleted exactly that. The last test here is the end-to-end proof.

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
        // v22.16 turned this into UNKNOWN. That reads as caution and is the opposite: on a
        // left-shifted row this cell holds MONDAY's real value, so it matches the base roster at
        // offset +1 and is the strongest single signal `detectShiftedRow` has. Deleting it is how
        // the safety rule disarmed the safety net.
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
        // Twelve of these on the CEA sheet alone — J. Haque 10:30-19:00, M. Okeke 11:25-23:25,
        // M. Robson 07:15-15:45 … none marked. v22.16 would have sent every one to review.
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
        // This asserted the opposite for one iteration, on a rule invented rather than measured:
        // "the exemption is about the Sunday COLUMN existing". It is not. A roster with no Sunday
        // column is a FORMAT — `hasSundayColumn` in index.js exists for it — and flagging index 0
        // there would put ~44 unreadable rows in front of an admin on every upload, for a day the
        // sheet does not claim to cover. A blank Sunday cell and an absent Sunday column have the
        // same honest answer: not rostered on Sunday.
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
        // What matters is that each row still carries SEVEN readable cells, because
        // `detectShiftedRow` scores only cells that are not UNKNOWN and needs >= 5 of 7 at +/-1.
        // Each week is the member's OWN base week read one day left, and the breaker is RUN on what
        // the server hands over (test audit, 7 Nov 2026). The breaker scores a read against the base
        // roster, so the made-up week this used before could never trip it: the test claimed the
        // breaker and never called it, and a breaker that refused nothing left it green.
        const members = ['G. Miller', 'S. Silva', 'M. Robson'];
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
    // First payday: 13 Feb 2026 → cutoff: 7 Feb 2026 (Saturday)
    test('Feb 7 2026 is a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 1, 7)), true);
    });
    // Second payday: 13 Mar 2026 → cutoff: 7 Mar 2026 (Saturday)
    test('Mar 7 2026 is a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 2, 7)), true);
    });
    // Third payday: 10 Apr 2026 → cutoff: 4 Apr 2026 (Saturday)
    test('Apr 4 2026 is a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 3, 4)), true);
    });
    test('Feb 8 2026 (Sunday after cutoff) is not a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 1, 8)), false);
    });
    test('Feb 6 2026 (Friday before cutoff) is not a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 1, 6)), false);
    });
    test('Jan 1 2026 (before first payday) is not a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 0, 1)), false);
    });
    // 28-day cycle: May 2 2026 is next after Apr 4
    test('May 2 2026 is a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 4, 2)), true);
    });
    // 28-day cycle: May 30 2026 is next after May 2 → Jun 5 payday
    test('May 30 2026 is a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 4, 30)), true);
    });
    test('May 29 2026 (Friday before cutoff) is not a cutoff day', () => {
        assert.equal(isPayCutoffDay(new Date(2026, 4, 29)), false);
    });
});

// ── nameToEmail ───────────────────────────────────────────────────────────────

describe('nameToEmail', () => {
    test('G. Miller', () => {
        assert.equal(nameToEmail('G. Miller'), 'g.miller@myb-roster.local');
    });
    test('N. Tuck', () => {
        assert.equal(nameToEmail('N. Tuck'), 'n.tuck@myb-roster.local');
    });
    test('C. Francisco-Charles', () => {
        assert.equal(nameToEmail('C. Francisco-Charles'), 'c.franciscocharles@myb-roster.local');
    });
    test('F. Mohamed', () => {
        assert.equal(nameToEmail('F. Mohamed'), 'f.mohamed@myb-roster.local');
    });
});

// ── nameToPassword ────────────────────────────────────────────────────────────

describe('nameToPassword', () => {
    test('G. Miller → miller', () => {
        assert.equal(nameToPassword('G. Miller'), 'miller');
    });
    test('short surname padded to 6 chars: N. Tuck → tucktu', () => {
        assert.equal(nameToPassword('N. Tuck'), 'tucktu');
    });
    test('long surname unchanged: C. Francisco-Charles', () => {
        assert.equal(nameToPassword('C. Francisco-Charles'), 'franciscocharles');
    });
    test('hyphen removed from surname', () => {
        assert.equal(nameToPassword('R. Forrester-Blackstock'), 'forresterblackstock');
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

describe('isPayCutoffDay agrees with isCutoffDate over full 2026 calendar year', () => {
    test('all dates Jan–Dec 2026 agree', () => {
        const mismatches = [];
        for (let month = 0; month < 12; month++) {
            const daysInMonth = new Date(2026, month + 1, 0).getDate();
            for (let day = 1; day <= daysInMonth; day++) {
                const d = new Date(2026, month, day);
                const fromHelper = isPayCutoffDay(d);
                const fromRoster = isCutoffDate(d);
                if (fromHelper !== fromRoster) {
                    const iso = `${2026}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    mismatches.push(`${iso}: isPayCutoffDay=${fromHelper} isCutoffDate=${fromRoster}`);
                }
            }
        }
        assert.deepEqual(mismatches, [], `Implementations disagree on ${mismatches.length} date(s):\n${mismatches.join('\n')}`);
    });
});

// ── buildPushPayload (notification design language) ───────────────────────────
describe('buildPushPayload', () => {
    const BASE = 'https://myb-roster.web.app';

    test('huddle: "📋 Latest Daily Huddle", huddle tag, scope-relative #huddle deep link', () => {
        const p = buildPushPayload({ feature: 'huddle', body: 'The plan for the day ahead. Tap to read it.', baseUrl: BASE });
        assert.equal(p.title, '📋 Latest Daily Huddle');
        assert.equal(p.tag, 'huddle');
        assert.equal(p.url, `${BASE}/#huddle`);
        assert.equal(p.body, 'The plan for the day ahead. Tap to read it.');
    });

    test('circular and newsletter use their feature emoji + "Latest" headline, in the full document name', () => {
        const c = buildPushPayload({ feature: 'circular', body: 'x', baseUrl: BASE });
        assert.equal(c.title, '📰 Latest Weekly Retail Circular');
        assert.equal(c.url, `${BASE}/#circular`);
        const n = buildPushPayload({ feature: 'newsletter', body: 'x', baseUrl: BASE });
        assert.equal(n.title, '🗞️ Latest Marylebone Newsletter');
        assert.equal(n.url, `${BASE}/#newsletter`);
    });

    test('pay (event): caller-supplied headline + url, pay-reminder tag', () => {
        const p = buildPushPayload({
            feature: 'pay',
            headline: 'Pay cut-off today — payday Friday',
            body: 'Shifts up to today are paid on 28 March. Tap to open the Pay Calculator.',
            url: `${BASE}/paycalc.html?payday=2026-03-28`,
        });
        assert.equal(p.title, '💷 Pay cut-off today — payday Friday');
        assert.equal(p.tag, 'pay-reminder');
        assert.equal(p.url, `${BASE}/paycalc.html?payday=2026-03-28`);
    });

    test('unknown feature throws', () => {
        assert.throws(() => buildPushPayload({ feature: 'bogus', body: 'x', baseUrl: BASE }), /Unknown notification feature/);
    });

    test('event feature without headline/url throws (no silent bad payload)', () => {
        assert.throws(() => buildPushPayload({ feature: 'pay', body: 'x', baseUrl: BASE }), /No headline/);
    });

    test('a hash-path feature with no baseUrl throws — it never builds "undefined/#huddle" (import-server-8)', () => {
        const hashed = Object.entries(NOTIFICATION_FEATURES).filter(([, f]) => f.hashPath).map(([k]) => k);
        assert.ok(hashed.length >= 3, 'premise: the document features deep-link by hash path');
        for (const feature of hashed) {
            assert.throws(() => buildPushPayload({ feature, body: 'x' }), /No url for notification feature/, feature);
            assert.throws(() => buildPushPayload({ feature, body: 'x', baseUrl: '' }), /No url/, `${feature}, empty base`);
        }
        assert.equal(buildPushPayload({ feature: 'timetable', body: 'x', url: `${BASE}/trains.html` }).url, `${BASE}/trains.html`,
            'an explicit url still needs no base');
    });

    test('enforces the length budgets: an over-long caller headline/body is clipped with an ellipsis', () => {
        const longHead = 'Payday Friday and a great many extra words that run well past the forty character title budget';
        const longBody = 'Open the Pay Calculator to estimate your pay for this period and also read a lot of additional text far beyond the eighty character body budget line';
        const p = buildPushPayload({
            feature: 'pay', headline: longHead, body: longBody, url: `${BASE}/paycalc.html`,
        });
        assert.ok(p.title.length <= 40, `title clipped to budget (was ${p.title.length})`);
        assert.ok(p.body.length <= 80, `body clipped to budget (was ${p.body.length})`);
        assert.ok(p.title.endsWith('…') && p.body.endsWith('…'), 'clipped text ends with an ellipsis');
        assert.ok(p.title.startsWith('💷'), 'the leading feature emoji is preserved through the clip');
    });

    test('within-budget headline/body are returned unchanged (no spurious ellipsis)', () => {
        const p = buildPushPayload({ feature: 'huddle', body: 'The plan for the day ahead. Tap to read it.', baseUrl: BASE });
        assert.equal(p.title, '📋 Latest Daily Huddle');
        assert.equal(p.body, 'The plan for the day ahead. Tap to read it.');
    });

    test('design-language invariants hold for every feature: one leading emoji, no exclamation, title within budget', () => {
        for (const [key, f] of Object.entries(NOTIFICATION_FEATURES)) {
            const title = f.defaultHeadline ? `${f.emoji} ${f.defaultHeadline}` : `${f.emoji} Pay cut-off today — payday Friday`;
            assert.ok(title.startsWith(f.emoji), `${key} title must lead with its feature emoji`);
            assert.ok(!title.includes('!'), `${key} title must not use an exclamation mark`);
            assert.ok(title.length <= 40, `${key} title "${title}" exceeds the 40-char budget (${title.length})`);
            assert.ok(typeof f.tag === 'string' && f.tag.length > 0, `${key} must have a stable tag`);
        }
    });
});

// ── isAllowedPushEndpoint (v24.48, external audit F4) ────────────────────────────────────────────
describe('isAllowedPushEndpoint — the server sends only to a real push service', () => {
    test('every browser family the staff use is allowed', () => {
        for (const ep of [
            'https://fcm.googleapis.com/fcm/send/abc:def',
            'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
            'https://web.push.apple.com/QGuQ',
            'https://wns2-db5p.notify.windows.com/w/?token=BQYA',
            'https://android.googleapis.com/gcm/send/abc',
        ]) assert.equal(isAllowedPushEndpoint(ep), true, ep);
    });
    test('a lookalike host, a loopback or private address, a plain-http URL, credentials or a port are refused', () => {
        for (const ep of [
            'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com/x', 'https://googleapis.com/x',
            'https://127.0.0.1:8443/audit-only', 'https://localhost/x', 'https://10.0.0.5/x', 'https://169.254.169.254/latest',
            'http://fcm.googleapis.com/fcm/send/x', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x',
            '', 'not a url', null, undefined, 42, 'https://fcm.googleapis.com/' + 'a'.repeat(3000),
        ]) assert.equal(isAllowedPushEndpoint(ep), false, String(ep));
    });
});

// ── shouldDeleteSubscription (fan-out dead-subscription decision, v16.15/v16.81) ──────────────
describe('shouldDeleteSubscription', () => {
    test('deletes on 410 Gone and 404 Not Found (genuinely dead endpoints)', () => {
        assert.equal(shouldDeleteSubscription(410), true);
        assert.equal(shouldDeleteSubscription(404), true);
    });
    test('does NOT delete on 401 — a VAPID-auth misconfig would wipe the whole collection', () => {
        assert.equal(shouldDeleteSubscription(401), false);
    });
    test('does NOT delete on transient/server errors (5xx, 429, network) or missing status', () => {
        for (const code of [500, 502, 503, 429, 400, 403, undefined, null, 0, NaN])
            assert.equal(shouldDeleteSubscription(code), false, `status ${code} must be kept`);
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
    test('rejects bad format', () => {
        for (const bad of ['2026/04/11', '11-04-2026', '2026-4-11', 'x', '', '2026-04-11T00:00'])
            assert.equal(parseStrictIsoDate(bad), null, bad);
    });
    test('rejects JS-normalised impossible dates', () => {
        assert.equal(parseStrictIsoDate('2026-02-30'), null); // would normalise to 2026-03-02
        assert.equal(parseStrictIsoDate('2025-02-29'), null); // 2025 not a leap year
        assert.equal(parseStrictIsoDate('2026-13-01'), null);
        assert.equal(parseStrictIsoDate('2026-00-10'), null);
    });
    test('accepts a valid leap day', () => {
        assert.ok(parseStrictIsoDate('2028-02-29') instanceof Date);
    });
    test('non-string input → null', () => {
        assert.equal(parseStrictIsoDate(null), null);
        assert.equal(parseStrictIsoDate(20260411), null);
    });
});

// ── setupRosterAuth pure decision helpers (B4) ────────────────────────────────
// The onRequest handler uses the Firebase Admin SDK and can't run in the sandbox; these are the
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
    // THE PREVIEWED UIDS (review D1). Absent is a client older than them, and keeps the old sweep;
    // anything sent that is not a list of uids is an EMPTY list, which disables nobody.
    test('confirmUids: absent is null, a list is its distinct non-empty strings, anything else is empty', () => {
        assert.equal(parseSetupActionFlags({ removeOrphans: true }, null).confirmUids, null);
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
        activeMembers: ['G. Miller', 'A. Staff', 'S. Silva', 'S. Stewart'],
        roles: { admin: ['G. Miller'], manager: ['S. Stewart'], designer: ['G. Miller', 'S. Silva'] },
    };
    test('valid config returns the lists + a deduped processMembers union', () => {
        const r = resolveRosterAuthConfig(GOOD);
        assert.equal(r.error, undefined);
        assert.deepEqual(r.admin, ['G. Miller']);
        assert.deepEqual(r.manager, ['S. Stewart']);
        assert.deepEqual(r.designer, ['G. Miller', 'S. Silva']);
        // processMembers = union(active, admin, manager, designer), deduped, no duplicates.
        assert.deepEqual([...r.processMembers].sort(), ['A. Staff', 'G. Miller', 'S. Silva', 'S. Stewart']);
    });
    test('a role-holder MISSING from activeMembers is still unioned in (lockout guard)', () => {
        const r = resolveRosterAuthConfig({
            activeMembers: ['A. Staff'],
            roles: { admin: ['G. Miller'], manager: [], designer: ['S. Silva'] },
        });
        assert.equal(r.error, undefined);
        assert.ok(r.processMembers.includes('G. Miller'), 'admin unioned in even if absent from activeMembers');
        assert.ok(r.processMembers.includes('S. Silva'), 'designer unioned in too');
    });
    test('a MANAGER missing from activeMembers is unioned in as well', () => {
        // The case above passes `manager: []`, so dropping `...manager` from the union left this suite
        // and the endpoint suite green (sign-in audit D4). A manager outside the grade lists would then
        // be neither stamped nor protected: the confirmed leaver sweep disables them, and the tier the
        // whole station's on-behalf writes depend on goes with the account.
        const r = resolveRosterAuthConfig({
            activeMembers: ['A. Staff'],
            roles: { admin: ['G. Miller'], manager: ['S. Stewart'], designer: [] },
        });
        assert.equal(r.error, undefined);
        assert.ok(r.processMembers.includes('S. Stewart'), 'manager unioned in even if absent from activeMembers');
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
    test('missing manager/designer lists default to empty (not an error)', () => {
        const r = resolveRosterAuthConfig({ activeMembers: ['A. Staff'], roles: { admin: ['G. Miller'] } });
        assert.equal(r.error, undefined);
        assert.deepEqual(r.manager, []);
        assert.deepEqual(r.designer, []);
    });
});

describe('claimsForTier', () => {
    const sets = (a, m, d) => ({ adminSet: new Set(a), managerSet: new Set(m), designerSet: new Set(d) });
    test('plain member → { name, member } only', () => {
        assert.deepEqual(claimsForTier('A. Staff', sets([], [], [])), { name: 'A. Staff', member: 'A. Staff' });
    });
    test('admin → { name, member, admin }', () => {
        assert.deepEqual(claimsForTier('G. Miller', sets(['G. Miller'], [], [])), { name: 'G. Miller', member: 'G. Miller', admin: true });
    });
    test('manager → { name, member, manager }', () => {
        assert.deepEqual(claimsForTier('S. Stewart', sets([], ['S. Stewart'], [])), { name: 'S. Stewart', member: 'S. Stewart', manager: true });
    });
    test('admin OUTRANKS manager — a member in both gets admin only, never manager', () => {
        const c = claimsForTier('G. Miller', sets(['G. Miller'], ['G. Miller'], []));
        assert.deepEqual(c, { name: 'G. Miller', member: 'G. Miller', admin: true });
        assert.equal(c.manager, undefined);
    });
    test('linksDesigner is additive — an admin who is also a designer gets both', () => {
        assert.deepEqual(claimsForTier('G. Miller', sets(['G. Miller'], [], ['G. Miller'])),
            { name: 'G. Miller', member: 'G. Miller', admin: true, linksDesigner: true });
    });
    test('an ordinary designer (S. Silva) → { name, member, linksDesigner } (no admin/manager)', () => {
        assert.deepEqual(claimsForTier('S. Silva', sets([], [], ['S. Silva'])),
            { name: 'S. Silva', member: 'S. Silva', linksDesigner: true });
    });
    test('`member` is the roster name itself, so one person\'s claim is never read as another\'s', () => {
        for (const n of ['A. Staff', 'G. Miller', 'S. Stewart']) {
            assert.equal(claimsForTier(n, sets(['G. Miller'], ['S. Stewart'], [])).member, n);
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
    // — with the other days off PRINTED. Until Nov 2026 these fixtures wrote both empty cells as RD,
    // the shape from before the BLANK token, which is how a repair writing the dropped Wednesday as a
    // rest day passed for correct (import-server-4).
    const TRUE_ROW  = ['RD', '06:00-14:00', '07:00-15:00', blankCellMeaning(3, 'Wednesday'), '08:00-16:00', '09:00-17:00', 'RD'];
    const TRUE_SCAN = ['blank', '06:00-14:00', '07:00-15:00', 'blank', '08:00-16:00', '09:00-17:00', 'RD'];
    // The row read that dropped the empty Wednesday: Thursday on, one day left, and the slot it ran out
    // of reported empty — the Saturday question.
    const DRIFTED   = ['RD', '06:00-14:00', '07:00-15:00', '08:00-16:00', '09:00-17:00', 'RD', blankCellMeaning(6, 'Saturday')];

    test('full agreement → row untouched', () => {
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(TRUE_ROW) }];
        applyColumnScanCrossCheck(entries, scanOf(TRUE_SCAN), HEADERS, DATES);
        assert.deepEqual(entries[0].shifts, shiftsOf(TRUE_ROW));
    });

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

        const b = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(b, Object.fromEntries(HEADERS.map(h => [h, { 'S. Other': 'RD' }])), HEADERS, DATES);
        assert.deepEqual(b[0].shifts, shiftsOf(drifted));

        const c = [{ memberName: 'G. Miller', shifts: shiftsOf(drifted) }];
        applyColumnScanCrossCheck(c, scanOf(Array(7).fill('### garble ###')), HEADERS, DATES);
        assert.deepEqual(c[0].shifts, shiftsOf(drifted));
    });

    test('too few signalled days (<5) never auto-repairs — flags instead (conservative)', () => {
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(DRIFTED) }];
        // Only 3 columns carry a signal for this member.
        const partial = { 'Wed': { 'G. Miller': 'blank' }, 'Thu': { 'G. Miller': '08:00-16:00' }, 'Fri': { 'G. Miller': '09:00-17:00' } };
        applyColumnScanCrossCheck(entries, partial, HEADERS, DATES);
        assert.ok(entries[0].shifts[DATES[3]].startsWith('UNKNOWN|'), 'Wed flagged');
        assert.equal(entries[0].shifts[DATES[1]], '06:00-14:00', 'unsignalled days untouched');
    });

    // THE REPAIR'S TWO THRESHOLDS, AT THEIR EDGES (test audit, 7 Nov 2026). A repair needs at least
    // two disagreeing days and five signalled ones. The isolated-cell case above puts its one
    // disagreement on Thursday, where neither shift could ever verify, so it never tests the "two";
    // and the "<5" case uses three signalled days, so a floor of four passed it too. Both lowered
    // thresholds left every suite green.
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
    });

    test('cells the row read already flagged UNKNOWN are left alone (no double-flag)', () => {
        const row = [...TRUE_ROW]; row[2] = 'UNKNOWN|smudge';
        const entries = [{ memberName: 'G. Miller', shifts: shiftsOf(row) }];
        applyColumnScanCrossCheck(entries, scanOf(TRUE_SCAN), HEADERS, DATES);
        assert.equal(entries[0].shifts[DATES[2]], 'UNKNOWN|smudge');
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
        // The exact screenshot scenario: a long-term-sick "OD" block that the parsed row missed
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
        // its empty trailing Saturday arriving as the blank-Saturday question (since v22.25; this
        // fixture said 'RD', the older shape, until a printed rest Saturday stopped counting as empty).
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
            { memberName: 'L. Springer', shifts: shiftsOf(ROW) },
        ];
        // Full coverage for Miller; only 2 columns carry Springer.
        const scan = Object.fromEntries(HEADERS.map((h, i) => {
            const col = { 'G. Miller': ROW[i] === 'RD' ? 'blank' : ROW[i] };
            if (h === 'Mon' || h === 'Thu') col['L. Springer'] = ROW[i];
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
        const n = buildResetRequestNotice('S. Silva', 1);
        assert.equal(n.headline, 'Reset requests — 1 waiting');
        assert.equal(n.body, 'S. Silva asked for a password reset.');
        assert.ok(!/other/.test(n.body));
    });

    test('the headline carries the queue depth, because the tag makes each push REPLACE the last', () => {
        assert.equal(buildResetRequestNotice('S. Silva', 3).headline, 'Reset requests — 3 waiting');
        assert.equal(buildResetRequestNotice('S. Silva', 12).headline, 'Reset requests — 12 waiting');
    });

    test('names the member who just asked, and counts the OTHERS (not the total) in the body', () => {
        // ONE wording for any count (owner, 26 Nov 2026): the single request's sentence, then the others.
        assert.equal(buildResetRequestNotice('S. Silva', 2).body,
                     'S. Silva asked for a password reset. 1 other waiting.');
        assert.equal(buildResetRequestNotice('S. Silva', 4).body,
                     'S. Silva asked for a password reset. 3 others waiting.');
    });

    // Fail SAFE, never throw: this runs inside the public endpoint's success path, and the caller
    // already degrades a failed count read to 1. A junk value must produce a sane notification, not
    // "NaN waiting" — and certainly not an exception that loses the notification.
    test('coerces junk, zero and negative counts to a single waiting request', () => {
        for (const bad of [0, -5, NaN, null, undefined, 'lots', {}]) {
            const n = buildResetRequestNotice('S. Silva', /** @type {any} */ (bad));
            assert.equal(n.headline, 'Reset requests — 1 waiting', `${String(bad)} → 1`);
            assert.ok(!/NaN|undefined|null/.test(n.headline + n.body));
        }
    });

    test('a fractional count is floored rather than rendered with a decimal point', () => {
        assert.equal(buildResetRequestNotice('S. Silva', 2.7).headline, 'Reset requests — 2 waiting');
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
        const n = buildResetRequestNotice('S. Silva', 2);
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
        assert.deepEqual(stats, { total: 3, last7: 1, last30: 2, neverSignedIn: 0 });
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
        assert.deepEqual(stats, { total: 4, last7: 0, last30: 0, neverSignedIn: 4 });
    });

    // A leaver is not a provisioned account waiting to be used. Counting them in `total` would
    // permanently depress the "N of M" ratio the card shows.
    test('disabled (leaver) accounts are ignored entirely, including in the total', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 1),
            user('b.two@myb-roster.local', 1, /* disabled */ true),
            user('c.three@myb-roster.local', null, /* disabled */ true),
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0 });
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
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0 });
    });

    test('a non-roster account of any kind in the project is excluded', () => {
        const stats = summariseSignIns([
            user('a.one@myb-roster.local', 1),
            user('someone@gmail.com', 1),
            user('service-account@example.com', null),
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0 });
    });

    // Mirrors recordUsage's write-time CONFIG.ADMIN_NAMES filter — the figures must reflect real
    // staff, not the developer's own testing, or the two halves of the card would disagree. The
    // caller omits admins from the allowlist rather than passing a separate denylist.
    test('admins are excluded by absence from the allowlist, case-insensitively', () => {
        const stats = summariseSignIns([
            user('G.Miller@MYB-Roster.local', 1),   // admin: not in ROSTER
            user('A.One@MYB-Roster.local', 1),      // roster member, mixed case
        ], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0 });
    });

    test('an account with no email is skipped rather than counted as never-signed-in', () => {
        const stats = summariseSignIns([{ metadata: { lastSignInTime: null } }], NOW, ROSTER);
        assert.deepEqual(stats, { total: 0, last7: 0, last30: 0, neverSignedIn: 0 });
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
    });

    // Clock skew must never make a real member vanish from the count.
    test('a future sign-in timestamp counts as recent, not as an error', () => {
        const stats = summariseSignIns([user('a.one@myb-roster.local', -5)], NOW, ROSTER);
        assert.deepEqual(stats, { total: 1, last7: 1, last30: 1, neverSignedIn: 0 });
    });

    test('an empty or junk user list yields zeroes rather than throwing', () => {
        for (const bad of [[], null, undefined, 'nope', {}]) {
            assert.deepEqual(summariseSignIns(/** @type {any} */ (bad), NOW, ROSTER),
                             { total: 0, last7: 0, last30: 0, neverSignedIn: 0 });
        }
        assert.deepEqual(summariseSignIns([null, undefined], NOW, ROSTER),
                         { total: 0, last7: 0, last30: 0, neverSignedIn: 0 });
    });

    // Fail CLOSED on a missing allowlist: a visibly-wrong zero beats a plausible number counted from
    // an unknown population on a card whose whole claim is exactness.
    test('a missing or empty allowlist counts nothing rather than everything', () => {
        const users = [user('a.one@myb-roster.local', 1), user('b.two@myb-roster.local', null)];
        for (const list of [new Set(), null, undefined]) {
            assert.deepEqual(summariseSignIns(users, NOW, /** @type {any} */ (list)),
                             { total: 0, last7: 0, last30: 0, neverSignedIn: 0 });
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
        assert.deepEqual(stats, { total: 5, last7: 2, last30: 3, neverSignedIn: 1 });
    });
});

// ── shouldNotifyAdmin — one push per burst, not one per name (v18.97) ───────────────────────────
// The per-member throttle bounds how often ONE person can ring the admin's phone. It does nothing
// about a caller walking the PUBLIC roster and filing one request per name, which produced one
// targeted push each (external review). Fifty buzzes is both the nuisance and the reason a genuine
// request would then be ignored.
//
// The timestamps are the other rows' `notifiedAt` — when a push was ACCEPTED — not their
// `requestedAt` (v21.85, external review). The old criterion read "another request arrived recently"
// as "the admin was told recently", so a first push that failed silenced the next member's real
// request for the rest of the window. These cases are unchanged in shape because the function only
// ever compared millis; what changed is which millis the endpoint hands it, and that is asserted in
// auth-endpoints.test.mjs where the two meet.
describe('shouldNotifyAdmin', () => {
    const FIVE_MIN = 5 * 60 * 1000;
    const NOW = 1_700_000_000_000;

    test('notifies when nobody else has been notified at all', () => {
        assert.equal(shouldNotifyAdmin([], NOW, FIVE_MIN), true);
    });

    test('notifies when every other notification is older than the window', () => {
        assert.equal(shouldNotifyAdmin([NOW - FIVE_MIN, NOW - 86_400_000], NOW, FIVE_MIN), true);
    });

    // The burst case: the roster is public, so fifty valid names can be filed in seconds. The first
    // rings; the rest ride on it — and because the feature shares one notification tag carrying the
    // queue depth, that first push stays an accurate summary of the whole queue.
    test('stays silent when another push was accepted inside the window', () => {
        assert.equal(shouldNotifyAdmin([NOW - 1000], NOW, FIVE_MIN), false);
        assert.equal(shouldNotifyAdmin([NOW - (FIVE_MIN - 1)], NOW, FIVE_MIN), false);
    });

    test('one recent notification among many old ones is enough to coalesce', () => {
        assert.equal(shouldNotifyAdmin([NOW - 86_400_000, NOW - 2000, NOW - 90_000_000], NOW, FIVE_MIN), false);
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

    // A device clock ahead of the server must not silence the admin indefinitely.
    test('a future timestamp never suppresses the notification', () => {
        assert.equal(shouldNotifyAdmin([NOW + 600_000], NOW, FIVE_MIN), true);
    });

    test('the window boundary is exclusive — exactly one window old notifies again', () => {
        assert.equal(shouldNotifyAdmin([NOW - FIVE_MIN], NOW, FIVE_MIN), true);
    });
});

// ── EQUAL START/END IS NOT A SHIFT (v20.39, whole-app audit §23/24) ─────────────────────────────
//
// Duration maths across this app treats end <= start as an OVERNIGHT WRAP — which is right for
// 22:00-06:00 and catastrophic for 08:00-08:00, because the wrap turns a zero-length range into a
// TWENTY-FOUR HOUR one. Manual entry already refuses it. The AI roster path did not, and nothing
// downstream re-checked: the review table renders it as a syntactically fine time, an admin applies
// it, and the pay calculator later reads a 24-hour worked day.
//
// It is a low-probability input (an OCR slip, or a genuinely mis-typed paper roster) with an
// expensive outcome, which is exactly the shape that earns a guard rather than a comment. The
// correct result is NOT a silent correction — nobody knows what the cell really said — so it must
// become UNKNOWN and go to human review, like every other unreadable cell.
test('normaliseShift: equal start and end is never accepted as a worked shift', () => {
    for (const raw of ['08:00-08:00', '0800-0800', '8:00-8:00', '00:00-00:00', '23:59-23:59']) {
        const out = normaliseShift(raw);
        assert.match(out, /^UNKNOWN\|/,
            `"${raw}" normalised to "${out}". Equal times are a zero-length range, and every ` +
            'duration helper in this app reads end <= start as an overnight wrap — so this would ' +
            'be paid as 24 hours. It must go to review, not be guessed at.');
    }
});

test('normaliseShift: an equal-time RDW is refused on BOTH orderings', () => {
    // RDW is overtime, so a 24-hour reading here is the most expensive version of the bug.
    for (const raw of ['RDW 08:00-08:00', '08:00-08:00 RDW', 'RDW 0800-0800']) {
        assert.match(normaliseShift(raw), /^UNKNOWN\|/, `"${raw}" was accepted as an RDW shift`);
    }
});

test('normaliseShift: genuine overnight and same-clock-hour ranges still work', () => {
    // The guard must catch equality, not "end < start" — an overnight shift is legitimate and
    // common on this roster, and 00:00-08:00 must not be mistaken for an empty range.
    assert.equal(normaliseShift('22:00-06:00'), '22:00-06:00');
    assert.equal(normaliseShift('00:00-08:00'), '00:00-08:00');
    assert.equal(normaliseShift('08:00-16:00'), '08:00-16:00');
    assert.equal(normaliseShift('RDW 22:00-06:00'), 'RDW|22:00-06:00');
    // One minute apart is a real (if odd) range and must survive — the rule is equality, not brevity.
    assert.equal(normaliseShift('08:00-08:01'), '08:00-08:01');
});

// ── A PHYSICALLY BLANK WEEKDAY, ALL THE WAY THROUGH THE PIPELINE (1 Sep 2026, external review) ──
//
// v22.19 established that a blank cell is an ANSWER on Sunday and a QUESTION every other day, and
// wrote that rule into `buildSafeEntries`. The rule was correct and unreachable: the prompt still
// told the model "a blank cell = RD" in three places, so an obedient model returned an explicit
// "RD" for a physically empty Wednesday, the key arrived present and non-empty, and the fail-closed
// branch never ran. Reproduced through these very helpers: five blank weekdays, five explicit Rest
// Days, nothing warned. On the duplicate-sheet case — one person on a second roster who works only
// its Saturday — that is a second import proposing to overwrite the shifts the primary import just
// wrote.
//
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
        const safe = buildSafeEntries([{ memberName: 'S. Horsman', ...parsedRow }], HEADERS, DATES);
        const columnScan = {};
        HEADERS.forEach((h, i) => { columnScan[h] = { 'S. Horsman': colVals[i] }; });
        applyColumnScanCrossCheck(safe, columnScan, HEADERS, DATES);
        applySundayScanCorrections(safe, { 'S. Horsman': colVals[0] }, true, DATES);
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
    // cross-check that has since been removed as unsound — see the long note in
    // applyColumnScanCrossCheck. The residual is real on the PDF path: if the model writes "RD" for
    // a physically empty weekday, nothing downstream can tell that from a printed RD, and the day is
    // imported as a rest day. (The geometry path knows which cells are empty and sends that read to
    // the review — reviewRestReadsOfEmptyCells, functions/roster-prompt.js.) It is recorded in
    // KNOWN_LIMITATIONS.md rather than asserted here, because a test that pins today's shortfall as
    // the expected answer is how this repo ended up defending the ambiguous-commit defect for ten
    // versions.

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
            [{ memberName: 'S. Horsman', Mon: 'RD', Tue: 'RD', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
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
        const s = buildSafeEntries([{ memberName: 'S. Horsman', Sun: '-', Mon: '-', Tue: 'EMPTY', Wed: 'RD', Thu: 'RD', Fri: 'RD', Sat: 'RD' }],
            HEADERS, DATES)[0].shifts;
        assert.equal(s[SUN], 'RD', 'a dashed Sunday is the rest day a blank Sunday is');
        assert.match(s[DATES[1]], /^UNKNOWN\|no Monday cell was read/, 'a dashed Monday is the question a blank Monday is');
        assert.match(s[DATES[2]], /^UNKNOWN\|no Tuesday cell was read/, 'and so is one the model called EMPTY');
    });
});


// ── summariseAccountGaps ──────────────────────────────────────────────────────

/**
 * Organised by what each wrong answer COSTS, because the two directions are not remotely
 * symmetrical and only one of them is silent.
 *
 * MISSING A REAL GAP is the shipped failure this function was written for: a new starter with no
 * account, a new manager with no claim, a leaver still able to sign in. Nothing errors, every other
 * screen shows them as fine, and it is found when somebody complains — weeks later, in the leaver's
 * case possibly never.
 *
 * INVENTING ONE is the failure a hasty fix produces, and it is the one that kills the feature. The
 * strip this feeds disappears when clean, so its presence IS the signal; an item that is wrong, or
 * that is always there, costs the admin nothing to start ignoring — and then the real one, when it
 * comes, is ignored with it.
 */
describe('summariseAccountGaps', () => {
    const CFG = {
        processMembers: ['G. Miller', 'S. Silva', 'B. Toth'],
        adminSet:    new Set(['G. Miller']),
        managerSet:  new Set(['S. Silva']),
        designerSet: new Set(['G. Miller']),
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
            const users = allGood().filter(u => u.displayName !== 'B. Toth');
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, [{ name: 'B. Toth', why: 'no-account' }]);
        });

        test('a member whose account exists but is DISABLED', () => {
            // The returning-secondment case: still on the roster, cannot sign in, and the Account
            // status table renders their row exactly like everybody else's.
            const users = allGood().map(u => u.displayName === 'B. Toth' ? { ...u, disabled: true } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toth', why: 'disabled' }]);
        });

        test('a manager whose claim was never applied', () => {
            // Signs in, sees every page, and every write on somebody else's behalf permission-denies.
            const users = allGood().map(u =>
                u.displayName === 'S. Silva' ? { ...u, customClaims: { name: 'S. Silva' } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'S. Silva', why: 'claims' }]);
        });

        test('a member DEMOTED in roster-data but still carrying the old claim', () => {
            const users = allGood().map(u =>
                u.displayName === 'B. Toth' ? { ...u, customClaims: { name: 'B. Toth', manager: true } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toth', why: 'claims' }]);
        });

        test('a designer claim that was never applied', () => {
            // linksDesigner is additive and orthogonal, so it is the one an admin/manager comparison
            // that only looked at the TIER would miss.
            const users = allGood().map(u =>
                u.displayName === 'G. Miller' ? { ...u, customClaims: { name: 'G. Miller', admin: true } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'G. Miller', why: 'claims' }]);
        });

        test('an account provisioned before `member` existed (v24.24)', () => {
            // Every account on the day that release ships looks exactly like this: `name` right,
            // `member` absent. The audit naming them is how the admin learns Set up accounts must
            // run before the rules can require `member` — without it, the strip is clean and the
            // second release would lock the whole station out.
            const users = allGood().map(u =>
                u.displayName === 'B. Toth' ? { ...u, customClaims: { name: 'B. Toth' } } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toth', why: 'claims' }]);
        });

        test('an account with NO claim at all is `unstamped`, not `claims` — Set up accounts takes it BACK', () => {
            // Registered from outside at a roster address, or created and never stamped. The press that
            // fixes `claims` re-stamps the account; for this one it resets the password to the surname,
            // ends every session and removes any other way in (`mustReclaim`), and the admin is the
            // person who has to tell the member — so the audit names it apart (sign-in audit).
            for (const customClaims of [undefined, null, {}]) {
                const users = allGood().map(u => u.displayName === 'B. Toth' ? { ...u, customClaims } : u);
                assert.deepEqual(summariseAccountGaps(users, CFG).setUp, [{ name: 'B. Toth', why: 'unstamped' }],
                    `customClaims ${JSON.stringify(customClaims)}`);
            }
        });

        test('a DISABLED account with no claim is `unstamped` too: the take-back comes first, as it does in Set up accounts', () => {
            const users = allGood().map(u => u.displayName === 'B. Toth' ? { ...u, disabled: true, customClaims: {} } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp, [{ name: 'B. Toth', why: 'unstamped' }]);
        });

        test('`unstamped` is exactly mustReclaim\'s test — the audit names what the button will take back', () => {
            // Two copies of one predicate, because member-identity.js requires this file and a require
            // back would be a cycle. Pinned to each other instead.
            const { mustReclaim } = require('./functions/member-identity.js');
            for (const customClaims of [undefined, null, {}, { name: 'B. Toth' }, { admin: true }, { stamped: true },
                { name: 'B. Toth', member: 'B. Toth' }]) {
                const users = allGood().map(u => u.displayName === 'B. Toth' ? { ...u, customClaims } : u);
                const why = summariseAccountGaps(users, CFG).setUp.find(g => g.name === 'B. Toth')?.why;
                assert.equal(why === 'unstamped', mustReclaim({ customClaims }), `${JSON.stringify(customClaims)} read as ${why}`);
            }
        });

        // TWO THAT SET UP ACCOUNTS REFUSES (review D3, Nov 2026). Both came back as `claims` — "wrong
        // permissions: press Set up accounts" — and the press only reported the refusal. Each now carries
        // the reason the button gives, asked in the button's order (functions/auth-endpoints.js).
        test('a `member` claim that names somebody else is `other-member` — the button will not adopt it', () => {
            const { claimedByAnotherMember } = require('./functions/member-identity.js');
            const claims = { name: 'B. Toth', member: 'G. Miller' };
            assert.equal(claimedByAnotherMember({ email: nameToEmail('B. Toth'), customClaims: claims }), 'G. Miller', 'premise: the button refuses it');
            const users = allGood().map(u => u.displayName === 'B. Toth' ? { ...u, customClaims: claims } : u);
            assert.deepEqual(summariseAccountGaps(users, CFG).setUp,
                [{ name: 'B. Toth', why: 'other-member' }]);
        });

        test('a renamed member whose claim still derives this address is NOT `other-member`', () => {
            const users = allGood().map(u => u.displayName === 'B. Toth'
                ? { ...u, customClaims: { ...u.customClaims, name: 'B Toth', member: 'B Toth' } } : u);
            assert.notEqual(summariseAccountGaps(users, CFG).setUp[0]?.why, 'other-member');
        });

        test('a leaver whose account is still enabled', () => {
            const users = [...allGood(), {
                email: 'b.khalil@myb-roster.local', displayName: 'B. Khalil', disabled: false,
                customClaims: { name: 'B. Khalil' },
            }];
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, []);
            assert.deepEqual(gaps.leavers, ['B. Khalil']);
        });

        test('a leaver who renamed the account after a current member is listed by its address', () => {
            const users = [...allGood(), {
                email: 'b.khalil@myb-roster.local', displayName: 'G. Miller', disabled: false, customClaims: {},
            }];
            assert.deepEqual(summariseAccountGaps(users, CFG).leavers, ['b.khalil@myb-roster.local'],
                'a name the account chose for itself, beside a current member\'s, would be read as that member');
        });

        test('several gaps of different kinds are all reported', () => {
            const users = [provisioned('G. Miller'), { ...provisioned('S. Silva'), disabled: true }];
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, [
                { name: 'S. Silva', why: 'disabled' },
                { name: 'B. Toth',  why: 'no-account' },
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
            const users = [provisioned('G. Miller'), provisioned('S. Silva'), {
                email: 'b.khalil@myb-roster.local', displayName: 'B. Khalil', disabled: false,
                customClaims: {},
            }];
            const gaps = summariseAccountGaps(users, CFG);
            assert.deepEqual(gaps.setUp, [{ name: 'B. Toth', why: 'no-account' }]);
            assert.deepEqual(gaps.leavers, ['B. Khalil']);
        });
    });
});
