'use strict';

/**
 * functions/roster-parse-helpers.js — pure parse and name-derivation helpers for functions/ (no Firebase, secrets or
 * HTTP).
 *
 * **`.claude/rules/roster-import.md` IS THE CONTRACT FOR THIS PIPELINE — read it before changing anything here.** Every
 * rule in it is there because a week was written onto the wrong days, or nearly was.
 */

// ── What the model writes for a physically empty cell ──
//
// One token, and the model's ONLY job with an empty cell is to report it — never to decide it means RD, which the code
// below could not tell from a printed RD. What a blank MEANS is the day rule's. The row read and both scans ask one
// list (`BLANK_READINGS`, cell-day-rules.js), so one model's three reads cannot disagree about what an empty cell looks
// like.
const {
    BLANK_READINGS,
    isBlankReading, isNotAvailable, isNotAvailableSunday, blankCellMeaning,
    NAMES_A_STATUS, isRestDayWithDuty, DAY_LABELS, valuesByDayKey,
} = require('./cell-day-rules');
const { OTHER_DAY_NAMES, readOtherDayCell, namesOtherDay } = require('./roster-other-days');
const { isValidIsoDate, addDays } = require('./london-clock');
const { fieldsOf } = require('./caught');

// ── Shift normalisation ──

/**
 * A clock time in what follows a cell's first range: "14:00", "14.00", "1400", "600". Two of them are a second range,
 * so the test counts TIMES, never a separator (a separator list misses "to" or an em dash and returns the first range
 * alone). A duty code's number ("CEA 10", "SUP 1") is too short to count.
 */
const CLOCK_TIME = /(?<!\d)(?:\d{1,2}[:.]\d{2}|\d{3,4})(?!\d)/g;

/**
 * Normalise an AI shift value into the app's canonical format:
 *   "0530-1130", "05.30-11.30" → "05:30-11:30"
 *   "RD", "AL", "SPARE", "SICK" → unchanged (uppercase)
 *   "SP"          → "SPARE"
 *   "RDW"         → "RDW"  (the prompt asks for a time; the review flags its absence)
 *   "RDW 14:30-22:00" → "RDW|14:30-22:00"
 *   "NA", "N/A", "NS" → "RD"  (not available — a rest day on every day)
 *   "MTG", "MEET" → "MEET"; "10:00-14:00 MTG" → "MEET 10:00-14:00"  (a meeting keeps its times)
 * @param {string} raw - Shift value from Claude AI
 * @param {{ quiet?: boolean }} [opts] - `quiet` reads without logging: the grid read (roster-grid-read.js) logs one count
 *   for the whole week
 * @returns {string}   - Normalised shift value
 */
function normaliseShift(raw, { quiet = false } = {}) {
    if (typeof raw !== 'string') return 'RD';
    const s = raw.trim().toUpperCase();
    const warn = quiet ? () => {} : (/** @type {string} */ m) => console.warn(m);

    if (s.replace(/[./]/g, '') === 'SP') return 'SPARE';   // "SP" / "S.P." / "S/P"

    // The regexes below only constrain digit COUNT, so without this "29:75-88:90" would pass as a shift.
    const validHHMM = (/** @type {string} */ h, /** @type {string} */ m) => +h >= 0 && +h <= 23 && +m >= 0 && +m <= 59;

    // A WORKED RANGE NEEDS TWO DIFFERENT TIMES: every duration helper reads `end <= start` as an OVERNIGHT WRAP, so
    // 08:00-08:00 would become a TWENTY-FOUR HOUR shift and reach pay. `end < start` is an ordinary
    // night. A failure goes to UNKNOWN for review, never corrected.
    // NOR ONE LONGER THAN 12 HOURS, the longest a shift may be (admin-shift-rules.js): a misprinted or misread end
    // ("11:25-10:30") is 23 hours to every reader of it, and pay.
    const workedRange = (/** @type {string} */ h1, /** @type {string} */ m1, /** @type {string} */ h2, /** @type {string} */ m2) => {
        const mins = ((+h2 * 60 + +m2) - (+h1 * 60 + +m1) + 1440) % 1440;
        return validHHMM(h1, m1) && validHHMM(h2, m2) && mins > 0 && mins <= 720;
    };

    // RDW with a time, on EITHER side ("RDW 14:30-22:00", "14:30-22:00 RDW"): RDW is overtime and must not drop to a
    // plain shift. The `includes('RDW')` guard keeps a bare time out. Hours may be 1 digit (OCR drops a leading zero).
    const rdwMatch = s.match(/^(?:RDW\s+)?(\d{1,2})[:.]?(\d{2})[\s\-–]+(\d{1,2})[:.]?(\d{2})(?:\s+RDW)?$/);
    if (rdwMatch && s.includes('RDW') && workedRange(rdwMatch[1], rdwMatch[2], rdwMatch[3], rdwMatch[4])) {
        return `RDW|${rdwMatch[1].padStart(2, '0')}:${rdwMatch[2]}-${rdwMatch[3].padStart(2, '0')}:${rdwMatch[4]}`;
    }

    // Strip dots/slashes so punctuated paper-roster forms ("A/L", "A.L.", "R.D.") map to the canonical code too.
    const _code = s.replace(/[./]/g, '');
    if (['RD', 'OFF', 'AL', 'SPARE', 'SICK'].includes(_code)) return _code;

    if (isRestDayWithDuty(s)) return 'RD';   // "RD | CEA 3": the duty code beside a rest day is not the day

    // SN = sick on a day the person was NOT booked to work (owner decision): the REST DAY it already was, NOT a synonym
    // of SC (an absence). Its own list so roster-prompt-parity can read the code from the source.
    if (['SN'].includes(_code)) return 'RD';

    // NA and NS — NOT AVAILABLE — are REST DAYS, on every day (owner decision). The recognisers (cell-day-rules.js)
    // read the spellings for this and the Sunday scan repair alike.
    if (isNotAvailable(s) || isNotAvailableSunday(s)) return 'RD';

    // Paid-absence roster codes (owner decision): HA Hospital Appointment, OD paid absence (often long-term sickness),
    // SC sick on a booked turn, ML Maternity, CL Compassionate — all the app's Absent day ('SICK'). The reason is never
    // stored (GDPR), which is why five collapse to ONE value and CL must never reach a staff surface as itself.
    // ⚠️ A CODE MISSING FROM THIS LIST IS NOT A REST DAY — it falls to UNKNOWN (safe). An absence arriving as REST is
    // the deliberate base-rest-day guard in `normaliseCellValue` (roster-cell-rules.js, client-side).
    if (['HA', 'OD', 'SC', 'ML', 'CL'].includes(_code)) return 'SICK';

    // The Other family — roster-other-days.js, which reads each whole, its times included (owner decision).
    const otherDay = readOtherDayCell(s, workedRange);
    if (otherDay) return otherDay;

    if (s === 'RDW') {
        // The AI omitted the time: returned as-is so the review table shows it for correction.
        warn(`[parseRosterPDF] AI returned bare "RDW" with no time for "${raw}" — review table will flag it`);
        return s;
    }

    // A plain time range: "0530-1130", "05:30-11:30", "05.30-11.30", "0530 1130", "6:30-12:30".
    const match = s.match(/^(\d{1,2})[:.]?(\d{2})[\s\-–]+(\d{1,2})[:.]?(\d{2})$/);
    if (match && workedRange(match[1], match[2], match[3], match[4])) {
        return `${match[1].padStart(2, '0')}:${match[2]}-${match[3].padStart(2, '0')}:${match[4]}`;
    }

    // A valid time range with trailing content — "06:00-12:00 GER", a worked shift with a depot code. Extract the time:
    // defaulting to 'RD' over a base RD would MATCH and silently drop the shift.
    // NEVER WHEN THE CELL NAMES AN OTHER-FAMILY DAY ("06:00-14:00 TRG CEA 3") — a plain shift would throw the code away.
    // NOR WHEN THE REST IS A STATUS CODE, OR SAYS NOT WORKED ("06:00-14:00 SC", "… CANCELLED"): over the same base shift
    // it would match, no row would be drawn, and an absence or a day's leave would vanish. All go to review.
    // An RDW marker or the depot code GER may stand BEFORE the time as well ("RDW 06:00-12:00 CEA 3", "GER 06:00-12:00").
    const lead = s.match(/^(?:(?:RDW|GER)\s+)*(\d{1,2})[:.]?(\d{2})[\s\-–]+(\d{1,2})[:.]?(\d{2})\b/);
    if (lead && workedRange(lead[1], lead[2], lead[3], lead[4]) && !namesOtherDay(s) && !NAMES_A_STATUS.test(s.slice(lead[0].length))) {
        // …NOR WHEN THE REST IS A SECOND TIME RANGE ("06:00-10:00 / 14:00-18:00"): the WHOLE cell goes to review, as
        // half of it looks complete and is not. The app has no split shift.
        if ((s.slice(lead[0].length).match(CLOCK_TIME) || []).length >= 2) {
            warn('[parseRosterPDF] Two time ranges in one cell — flagged UNKNOWN for review');
            return `UNKNOWN|two times in one cell (${s.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)}) — check the PDF`;
        }
        const time = `${lead[1].padStart(2, '0')}:${lead[2]}-${lead[3].padStart(2, '0')}:${lead[4]}`;
        // Keep an RDW marker ("06:00-12:00 RDW GER" is OVERTIME), which the anchored rdwMatch rejects. The log lines
        // name the TIME, never the cell: the trailing text can be an absence's reason.
        if (/\bRDW\b/.test(s)) {   // word-boundaried so a stray substring (e.g. "…hARDWare…") can't force an RDW encode
            warn(`[parseRosterPDF] Extracted the leading RDW time ${time} from a cell with more text (the rest ignored) — review table will show it`);
            return `RDW|${time}`;
        }
        warn(`[parseRosterPDF] Extracted the leading time ${time} from a cell with more text (the rest ignored) — review table will show it`);
        return time;
    }

    // ⚠️ A BLANK CELL IS NOT A REST DAY, AND THAT IS NOT DECIDED HERE: `buildSafeEntries` applies the day rule to
    // blanks BEFORE this function. A fallback for a DIRECT caller only — do not route blanks here, nor delete those
    // guards on the strength of this line.
    if (s === '') return 'RD';

    // Unrecognised. Do NOT default to 'RD': over a base RD it would MATCH and the real shift would never be shown. A
    // review-only sentinel carries the raw text instead, its pipes stripped so they can't break "PREFIX|value"
    // decoding.
    const cleaned = s.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    // ONLY PIPES IS NOT A BLANK: something was in the cell, so it goes to review, on any day.
    if (cleaned === '') return 'UNKNOWN|only a line was read in this cell — check the PDF';
    // Its length, never its text (as above): the review row carries the text to the admin.
    warn(`[parseRosterPDF] Unrecognised shift value (${s.length} characters) — flagged UNKNOWN for review`);
    return `UNKNOWN|${cleaned}`;
}

/** What the grid puts before text printed across more than one day's cell (`readGridPage`, roster-geometry.js). */
const ACROSS_DAYS = '\u2194';

/**
 * What a cell the PDF PRINTS says, its lines (joined by ` | `) read as one.
 * @param {string} text @returns {string} as `normaliseShift`
 */
function readPrintedCell(text) {
    if (text.includes(ACROSS_DAYS)) {
        return `UNKNOWN|“${text.replaceAll(ACROSS_DAYS, '').replace(/\s*\|\s*/g, ' ').trim().slice(0, 40)}” is printed across more than one day — check the PDF`;
    }
    return normaliseShift(text.replace(/\s*\|\s*/g, ' '), { quiet: true });
}

// ── Week date building ──

/**
 * The 7 ISO dates (Sun–Sat) of a week.
 * @param {string} weekEnding - YYYY-MM-DD (must be a Saturday)
 * @returns {string[]} index 0 = Sunday, index 6 = Saturday (= weekEnding)
 */
function buildWeekDates(weekEnding) {
    return [6, 5, 4, 3, 2, 1, 0].map(back => addDays(weekEnding, -back));
}

// ── AI response JSON extraction ──

/**
 * Extract the roster's JSON object from a reply that may carry preamble, markdown fences or trailing text.
 * @param {string} text - Raw text from AI response
 * @returns {any} the MODEL'S JSON, unvalidated, so `any` is its honest type: each later layer checks a field before
 *   reading it
 * @throws {SyntaxError} if no JSON object is found or JSON is invalid
 */
function extractAIJson(text) {
    if (text.indexOf('{') === -1) {
        throw new SyntaxError('No JSON object found in AI response');
    }
    // Walk from each candidate '{', tracking brace depth outside string literals. A span that PARSES is not necessarily
    // the payload ("blank cells are {} in this output"), so the payload is recognised by its shape, with the first
    // parsed object a last resort.
    const looksLikeRoster = (/** @type {any} */ v) => Array.isArray(v.parsed) && Array.isArray(v.columnHeaders);
    let fallback = null, haveFallback = false;
    let firstErr = null;
    let searchFrom = text.indexOf('{');
    while (searchFrom !== -1) {
        let depth = 0, inStr = false, escaped = false, end = -1;
        for (let i = searchFrom; i < text.length; i++) {
            const ch = text[i];
            if (inStr) {
                if (escaped)            escaped = false;
                else if (ch === '\\')   escaped = true;
                else if (ch === '"')    inStr = false;
            } else if (ch === '"') {
                inStr = true;
            } else if (ch === '{') {
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0) { end = i; break; }
            }
        }
        // Unbalanced to EOF. Deliberately a STOP, not a skip to the next `{`: a reply cut off mid-object holds complete
        // inner objects, and one carrying `parsed` would be returned as the whole roster. A stray unclosed `{` in prose
        // looks the same, so that reply is refused too: uploading again beats saving part of a week.
        if (end === -1) break;
        try {
            const candidate = JSON.parse(text.slice(searchFrom, end + 1));
            if (looksLikeRoster(candidate)) return candidate;         // the payload — done
            if (!haveFallback) { fallback = candidate; haveFallback = true; }   // parsed, but not it
        } catch (e) {
            if (!firstErr) firstErr = e;             // remember the first failure for the message
        }
        searchFrom = text.indexOf('{', searchFrom + 1);   // not the payload — try the next candidate
    }
    if (haveFallback) return fallback;   // nothing matched the shape — behave as before
    throw new SyntaxError('No valid JSON object found in AI response' + (firstErr ? `: ${fieldsOf(firstErr).message}` : ''));
}

// ── Column header → day index mapping ──

// Day-name headers (lower case) → week index. Null-prototype, so an AI-supplied header naming an inherited property
// ('constructor', 'toString') is rejected as unrecognised rather than returning a truthy function.
const HEADER_TO_INDEX = Object.assign(Object.create(null), {
    'sun': 0, 'sunday': 0,
    'mon': 1, 'monday': 1,
    'tue': 2, 'tues': 2, 'tuesday': 2,
    'wed': 3, 'weds': 3, 'wednesday': 3,
    'thu': 4, 'thur': 4, 'thurs': 4, 'thursday': 4,
    'fri': 5, 'friday': 5,
    'sat': 6, 'saturday': 6,
});

/**
 * A raw AI column header ("Sun", "TUESDAY", " thurs ") as a 0–6 day index (Sun=0), or undefined. The 3-character
 * fallback takes forms not in the alias map. The SINGLE source for every parse layer that resolves a header, so they
 * cannot drift.
 * @param {unknown} header  a model-written header or day key: read through `String()`
 * @returns {number|undefined}
 */
function headerToDayIndex(header) {
    const key = String(header).trim().toLowerCase();
    return HEADER_TO_INDEX[key] ?? HEADER_TO_INDEX[key.slice(0, 3)];
}

/**
 * Map AI column headers to the week's ISO dates.
 * @param {string[]} columnHeaders - e.g. ['Sun', 'Mon', 'Tue', ...]
 * @param {string[]} dates         - 7 ISO dates from buildWeekDates()
 * @returns {{ columnDates: string[], error: null } | { columnDates: null, error: string }}
 */
function mapColumnHeadersToDates(columnHeaders, dates) {
    const columnDates = [];
    for (const header of columnHeaders) {
        const dayIndex = headerToDayIndex(header);
        if (dayIndex === undefined) {
            return { columnDates: null, error: `The AI returned an unrecognised column header: "${header}". Please try again.` };
        }
        columnDates.push(dates[dayIndex]);
    }
    if (new Set(columnDates).size !== columnDates.length) {
        return { columnDates: null, error: 'The AI returned duplicate day columns — please try again.' };
    }
    return { columnDates, error: null };
}

// ── Safe entry builder ──

/**
 * One member's week after the read: their roster name and a normalised value for each ISO date. Every layer after
 * `buildSafeEntries` reads and repairs it in place.
 * @typedef {{ memberName: string, shifts: Record<string, string> }} SafeEntry
 */

/**
 * The row that speaks for each member: the FIRST THAT SAYS ANYTHING. A real Dispatch sheet prints an EMPTY placeholder
 * above the same member's real row; the grid matcher breaks that tie the same way (`soleOccupied`, roster-geometry.js).
 * @param {any[]} parsedMembers  the model's rows
 * @returns {Map<string, any>}   trimmed memberName → the row that stands
 */
function memberRows(parsedMembers) {
    const says = (/** @type {any} */ e) => Object.keys(e).some(k => headerToDayIndex(k) !== undefined && !isBlankReading(e[k]));
    const out = new Map();
    for (const e of Array.isArray(parsedMembers) ? parsedMembers : []) {
        if (!e || typeof e !== 'object' || typeof e.memberName !== 'string' || !e.memberName.trim()) continue;
        const kept = out.get(e.memberName.trim());
        if (!kept || (!says(kept) && says(e))) out.set(e.memberName.trim(), e);
    }
    return out;
}

/**
 * Build safe shift entries from the AI's day-keyed members. A missing SUNDAY is 'RD'; a missing Mon–Sat day fails
 * closed to UNREADABLE (below).
 * @param {any[]}    parsedMembers  - the model's member objects, UNVALIDATED: every field is checked below before it is
 *   read
 * @param {string[]} columnHeaders  - column headers from AI output
 * @param {string[]} dates          - 7 ISO dates (Sun → Sat) from buildWeekDates()
 * @returns {SafeEntry[]}
 */
function buildSafeEntries(parsedMembers, columnHeaders, dates) {
    const safeEntries = [];
    const standing = memberRows(parsedMembers);
    for (const entry of parsedMembers) {
        // A non-object element (`"parsed": [null]`): this runs OUTSIDE the AI-call try/catch, so a TypeError would be a
        // 500 instead of the clean 502.
        if (!entry || typeof entry !== 'object') continue;
        if (typeof entry.memberName !== 'string' || !entry.memberName.trim()) continue;
        // Skip a repeated member: two rows would write one override doc twice, last-write-wins.
        const memberKey = entry.memberName.trim();
        if (standing.get(memberKey) !== entry) {
            console.warn(`[parseRosterPDF] Duplicate member "${memberKey}" in AI output — kept the first row that says anything, skipped this one`);
            continue;
        }

        // ── SUNDAY IS THE ONE COLUMN WHOSE BLANK IS AN ANSWER ── Rosters state their Mon–Sat unworked days (RD, AL,
        // SC, SN, OD, HA, ML, CL, NA); the Mon–Sat blanks measured were someone on a second roster who works only its
        // Saturday, and `RD` there would overwrite their PRIMARY roster's import. So Sunday defaults to RD and Mon–Sat
        // fails closed (roster-import.md).
        // **Sunday's exemption does NOT need the Sunday COLUMN**: on a Mon–Sat roster (`hasSundayColumn`, index.js) its
        // absence means "not rostered on Sunday". A missing weekday COLUMN correctly floods — a broken read.
        /** @type {Record<string, string>} */
        const shifts = {};
        for (let i = 0; i < dates.length; i++) {
            shifts[dates[i]] = blankCellMeaning(i, DAY_LABELS[i]);
        }

        // Tolerant lookup, so "Sunday" keys beside a "Sun" header still read the cell.
        const entryByDay = valuesByDayKey(entry);

        // TWO DIFFERENT FACTS, told apart in the log: a reported blank (evidence) and an absent key (no answer — a READ
        // FAILURE). They take the same branch; whether an absent key should go to review needs the rate these lines
        // measure.
        /** @type {string[]} */
        const blankKeys = [];
        /** @type {string[]} */
        const absentKeys = [];
        for (let i = 0; i < columnHeaders.length; i++) {
            const header   = columnHeaders[i];
            const key      = String(header).trim().toLowerCase();  // also used for the tolerant 3-char cell read below
            const dayIndex = headerToDayIndex(header);
            if (dayIndex === undefined) continue;

            const date  = dates[dayIndex];
            const raw   = entry[header] !== undefined ? entry[header] : entryByDay[key.slice(0, 3)];
            // An explicit BLANK, EMPTY or lone dash counts, not just an absent key.
            const blank = isBlankReading(raw);

            if (blank) {
                (raw === undefined || raw === null ? absentKeys : blankKeys).push(header);
                // The initialiser's rule again: that covers a day whose HEADER was never listed, this one a header
                // listed with nothing in it.
                shifts[date] = blankCellMeaning(dayIndex, DAY_LABELS[dayIndex]);
                continue;
            }

            shifts[date] = normaliseShift(String(raw).trim());
        }

        if (blankKeys.length > 0 || absentKeys.length > 0) {
            const parts = [];
            if (blankKeys.length)  parts.push(`reported blank [${blankKeys.join(', ')}]`);
            if (absentKeys.length) parts.push(`NO ANSWER for [${absentKeys.join(', ')}]`);
            const sunOnly = [...blankKeys, ...absentKeys].every(h => headerToDayIndex(h) === 0);
            console.warn(`[parseRosterPDF] ${entry.memberName}: ${parts.join('; ')}`
                + (sunOnly ? ' — Sunday, so filled with RD' : ' — sent to review rather than assumed to be a rest day'));
        }

        safeEntries.push({ memberName: memberKey, shifts });
    }
    return safeEntries;
}

// ── Sunday scan post-processing: functions/roster-sunday-repair.js ──


// ── Column-scan cross-check (the general day-shift defence) ──

// Scan tokens that read as a rest day on ANY day: the empty-cell words and the two printed rest codes.
// (`normaliseShift` reads NA and NS as rest.)
const BLANK_SCAN_TOKENS = new Set([...BLANK_READINGS, 'RD', 'OFF']);

/**
 * A raw columnScan value in the row read's vocabulary, so the two are comparable. Null when there is NO usable signal
 * (missing or unreadable) — the cross-check must fail OPEN on absent signal, never invent one.
 * @param {unknown} raw
 * @returns {string|null}
 */
function normaliseScanValue(raw) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string' && typeof raw !== 'number') return null;   // inherited fn / object → no signal
    const s = String(raw).trim();
    if (BLANK_SCAN_TOKENS.has(s.toUpperCase())) return 'RD';
    const norm = normaliseShift(s);
    return norm.startsWith('UNKNOWN|') ? null : norm;
}

/** A normalised shift as the admin's review message says it, in STAFF-FACING terms: "Absent", never the internal 'SICK';
 * "Training RDW 10:30-22:30", never 'TRG'. Whole: a time cut short reads as another time. @param {unknown} v @returns {string} */
function reviewLabel(v) {
    const s = String(v);
    if (s === 'SICK')              return 'Absent';
    if (s === 'RD' || s === 'OFF') return 'Rest day';
    if (s === 'AL')                return 'AL';
    if (s === 'SPARE')             return 'Spare';
    const [day, ...rest] = s.replace('RDW|', 'RDW ').split(' ');
    return [OTHER_DAY_NAMES[day] ?? day, ...rest].join(' ');
}

/** A value the cross-check can weigh: a string that was read, not an `UNKNOWN|…` already bound for review. @param {unknown} v */
const isRead = (v) => typeof v === 'string' && !v.startsWith('UNKNOWN|');

/** Row cell against column cell. The scan normalises OFF → 'RD' while the row keeps 'OFF', so OFF folds to RD on
 *  the row side, or every CES/bilingual rest day would false-flag. @param {string} rowV @param {string|undefined} colV */
const cellsAgree = (rowV, colV) => (rowV === 'OFF' ? 'RD' : rowV) === colV;

/**
 * The scan's columns by DAY, for a header the scan spelled differently ("Sunday" beside a "Sun" header).
 * @param {Record<string, unknown>} columnScan @returns {Record<number, unknown>}
 */
function scanColumnsByDay(columnScan) {
    /** @type {Record<number, unknown>} */
    const byDay = Object.create(null);
    for (const key of Object.keys(columnScan)) {
        const dayIndex = headerToDayIndex(key);
        if (dayIndex !== undefined && !(dayIndex in byDay)) byDay[dayIndex] = columnScan[key];
    }
    return byDay;
}

/**
 * One member's column reads: date → normalised value (signalled cells only), and which of those the scan read as an
 * EMPTY cell rather than a printed rest code.
 *
 * THE COLUMN SCAN IS NOT A WITNESS TO BLANKNESS (tried and refused): it uses 'blank', 'OFF' and '-' INTERCHANGEABLY
 * within one real CES row, so a rule on it would flag ordinary rest days across a whole CES roster. The witness is the
 * PDF's geometry (roster-grid-read.js reads the cell itself); the AI fallback's residual is in
 * KNOWN_LIMITATIONS.md.
 * @param {string} memberName @param {Record<string, unknown>} columnScan @param {Record<number, unknown>} scanByDay
 * @param {string[]} columnHeaders @param {string[]} dates
 * @returns {{ colRead: Record<string, string>, scanBlank: Set<string> }}
 */
function readMemberColumns(memberName, columnScan, scanByDay, columnHeaders, dates) {
    /** @type {Record<string, string>} */
    const colRead = Object.create(null);
    /** @type {Set<string>} */
    const scanBlank = new Set();
    for (const header of columnHeaders) {
        const dayIndex = headerToDayIndex(header);
        if (dayIndex === undefined) continue;
        const column = columnScan[header] !== undefined ? columnScan[header] : scanByDay[dayIndex];
        if (!column || typeof column !== 'object') continue;
        const raw = /** @type {Record<string, unknown>} */ (column)[memberName];
        const v = normaliseScanValue(raw);
        if (v === null) continue;
        colRead[dates[dayIndex]] = v;
        if (isBlankReading(raw)) scanBlank.add(dates[dayIndex]);
    }
    return { colRead, scanBlank };
}

/**
 * Per-cell RDW repair (in place, on both reads), BEFORE the disagreement count: a read can agree on the TIME and drop
 * the RDW marker, so whichever read kept the marker wins, and it is not a disagreement.
 * @param {SafeEntry} entry @param {Record<string, string>} colRead
 */
function settleRdwMarkers(entry, colRead) {
    for (const d of Object.keys(colRead)) {
        const rowV = entry.shifts[d];
        if (!isRead(rowV)) continue;
        if (colRead[d] === `RDW|${rowV}`) {
            console.warn(`[parseRosterPDF] ${entry.memberName} ${d}: column scan kept an RDW marker the row read dropped — upgraded to "${colRead[d]}"`);
            entry.shifts[d] = colRead[d];
        } else if (rowV === `RDW|${colRead[d]}`) {
            colRead[d] = rowV;   // row kept the marker the scan dropped — align the comparison
        }
    }
}

/**
 * The week put right, where the disagreement PROVABLY is a one-day drift — or null. A dropped blank cell shifts only
 * the SUFFIX of the row after it, so anchor at the FIRST disagreeing day k and try both one-day suffix shifts:
 *   delta +1 (undo a DROPPED cell): days after k take the row value one slot earlier; day k is VACATED.
 *   delta -1 (undo an INSERTED/ghost cell): days from k take the row value one slot later; Saturday is vacated.
 * The vacated day takes the column scan's reading. Adopted ONLY if the repaired row then agrees with the column scan on
 * EVERY signalled day — two-source consensus (a non-drift disagreement scrambles the tail and fails this).
 * @param {Record<string, string>} shifts @param {{ colRead: Record<string, string>, scanBlank: Set<string> }} columns
 * @param {string[]} disagree @param {string[]} dates
 * @returns {{ week: Record<string, string>, from: string, direction: 'RIGHT'|'LEFT' }|null}
 */
function realignedWeek(shifts, { colRead, scanBlank }, disagree, dates) {
    const signalDates = Object.keys(colRead);
    if (disagree.length < 2 || signalDates.length < 5) return null;
    const k = dates.findIndex(d => disagree.includes(d));
    for (const delta of [1, -1]) {
        const vacated = delta === 1 ? k : 6;
        /** @type {Record<string, string>} */
        const week = Object.create(null);
        for (let i = 0; i < 7; i++) {
            week[dates[i]] = i === vacated ? colRead[dates[i]] : shifts[dates[i < k ? i : i - delta]];
        }
        if (!signalDates.every(d => cellsAgree(week[d], colRead[d]))) continue;
        // The vacated slot is WRITTEN as an honest read of that cell: Monday to Saturday a blank (or a slot no scan
        // read) is a question, never a rest day.
        const d = dates[vacated];
        if (colRead[d] === undefined || scanBlank.has(d)) week[d] = blankCellMeaning(vacated, DAY_LABELS[vacated]);
        return { week, from: dates[k], direction: delta > 0 ? 'RIGHT' : 'LEFT' };
    }
    return null;
}

/**
 * REST ↔ ABSENCE: exactly one read is 'SICK' (a positive OD/HA/SC/ML/CL code) and the other a rest day.
 * @param {string} rowV @param {string} colV
 */
function isRestAgainstAbsence(rowV, colV) {
    const isRest = (/** @type {string} */ x) => x === 'RD' || x === 'OFF';
    return (rowV === 'SICK' && isRest(colV)) || (isRest(rowV) && colV === 'SICK');
}

/**
 * Cross-check the row read against the column scan, cell by cell (in place). The ONLY entry for a one-day shift is the
 * visual ROW read; the columnScan is a SECOND, column-wise read (roster-import.md, layer 2):
 *   • They AGREE → keep it.
 *   • The whole disagreement realigns EXACTLY under a ±1-day shift (≥ 2 disagreements, ≥ 5 signalled days) → adopt the
 *   shifted row (`realignedWeek`).
 *   • Any OTHER disagreement → `UNKNOWN|…` (skip-only UNREADABLE, both readings shown), NEVER silently written — but
 *   for Rest ↔ Absent, which records the absence.
 * Fail-open: no scan / column / member / readable value → no signal for that cell.
 * ⚠️ ORDER IS LOAD-BEARING: BEFORE applySundayScanCorrections. A columnScan COPIED from the drifted row agrees with it
 * (a no-op) when run first; run after, it would silently REVERSE a correct Case-A repair. A Case-A PARTIAL repair
 * leaves the Sunday claim to the geometry witness (roster-sunday-repair.js); the client's detectShiftedRow is the catch
 * when that cannot run.
 * @param {SafeEntry[]} safeEntries - modified in place
 * @param {Record<string, any>|null|undefined} columnScan - { header: { memberName: rawCellValue } },
 *   UNVALIDATED: each column and cell is checked as it is read
 * @param {string[]} columnHeaders - column headers from AI output
 * @param {string[]} dates         - 7 ISO dates (Sun → Sat) from buildWeekDates()
 */
function applyColumnScanCrossCheck(safeEntries, columnScan, columnHeaders, dates) {
    // So the caller can tell the ADMIN when the fail-open path ran: failing open must not be invisible. `checked` =
    // members with a usable signal on ≥5 days (the auto-repair's bar). `choices` = both candidate VALUES for a
    // disagreement, keyed "memberName|date", which the review offers as a pick; absent, the row is skip-only.
    const stats = { checked: 0, total: safeEntries.length, choices: Object.create(null) };
    if (!columnScan || typeof columnScan !== 'object') return stats;
    if (!Array.isArray(columnHeaders) || dates.length < 7) return stats;

    const scanByDay = scanColumnsByDay(columnScan);
    for (const entry of safeEntries) {
        const columns = readMemberColumns(entry.memberName, columnScan, scanByDay, columnHeaders, dates);
        const { colRead } = columns;
        const signalDates = Object.keys(colRead);
        if (signalDates.length >= 5) stats.checked++;

        settleRdwMarkers(entry, colRead);
        const disagree = signalDates.filter(d => isRead(entry.shifts[d]) && !cellsAgree(entry.shifts[d], colRead[d]));
        if (disagree.length === 0) continue;

        const realigned = realignedWeek(entry.shifts, columns, disagree, dates);
        if (realigned) {
            Object.assign(entry.shifts, realigned.week);
            console.warn(`[parseRosterPDF] ${entry.memberName}: row read disagreed with the column scan on ${disagree.length} day(s) and realigns exactly under a one-day suffix ${realigned.direction}-shift from ${realigned.from} — day-drift repaired (repaired row matches the column scan everywhere)`);
            continue;
        }

        // No provable realignment: one kind of disagreement is resolved, the rest go to review.
        for (const d of disagree) {
            const rowV = entry.shifts[d];
            const colV = colRead[d];
            // RECORD THE ABSENCE — the ONLY disagreement auto-resolved: a dropped absence is SILENT (the person appears
            // to be working), a false one is visible and correctable, and an absence code is not hallucinated on a
            // blank cell. Not on Sunday. The SICK moves with the row if applySundayScanCorrections shifts it.
            if (d !== dates[0] && isRestAgainstAbsence(rowV, colV)) {
                console.warn(`[parseRosterPDF] ${entry.memberName} ${d}: row/column read disagreed Rest↔Absent — recorded as Absent (an absence code was read on one pass; never silently drop an absence)`);
                entry.shifts[d] = 'SICK';
                continue;
            }
            console.warn(`[parseRosterPDF] ${entry.memberName} ${d}: row read "${rowV}" ≠ column scan "${colV}" — flagged for review`);
            entry.shifts[d] = `UNKNOWN|${reviewLabel(rowV)} or ${reviewLabel(colV)}? (PDF unclear)`;
            // Both readings as VALUES, for the review's pick: row read first, column scan second.
            stats.choices[`${entry.memberName}|${d}`] = [rowV, colV];
        }
    }
    return stats;
}

// ── Strict calendar dates ──

/**
 * A strict YYYY-MM-DD date as its UTC-noon Date, or null: `isValidIsoDate` rejects impossible dates JavaScript would
 * normalise (2026-02-30).
 * @param {string} str
 * @returns {Date|null}
 */
function parseStrictIsoDate(str) {
    return isValidIsoDate(str) ? new Date(str + 'T12:00:00Z') : null;
}

// ── Pay cutoff detection ──

/**
 * The pay cycle's anchor payday and length — GENERATED into roster-members.json from CONFIG.FIRST_PAYDAY and
 * CONFIG.PAYDAY_INTERVAL_DAYS (roster-data.js). Never write them here: change CONFIG and run `npm run
 * generate:roster-members`.
 */
const PAY_CYCLE = require('./roster-members.json').payCycle;

/**
 * True on a pay cutoff day (the Saturday before payday). Mirrors isCutoffDate() in roster-data.js.
 * @param {Date} date - midnight local date to check
 * @returns {boolean}
 */
function isPayCutoffDay(date) {
    // Anchored in UTC, so the arithmetic is correct on any server timezone.
    const [anchorY, anchorM, anchorD] = String(PAY_CYCLE.firstPayday).split('-').map(Number);
    const FIRST_PAYDAY_MS = Date.UTC(anchorY, anchorM - 1, anchorD, 12, 0, 0); // the anchor payday, noon UTC
    const INTERVAL_DAYS   = PAY_CYCLE.intervalDays;
    const MS_PER_DAY      = 86_400_000;
    // The CALENDAR day at noon UTC, from the input's local parts (the caller builds `date` locally).
    const dayNoonUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
    // The Saturday before a Friday payday.
    const candidate = dayNoonUtc + 6 * MS_PER_DAY;
    const diff = candidate - FIRST_PAYDAY_MS;
    // abs, so the cycle is found before the anchor too.
    return Math.round(Math.abs(diff) / MS_PER_DAY) % INTERVAL_DAYS === 0;
}

// ── Firebase Auth name helpers ──

/** The SURNAME half of an account identity — every word after the first, lower-cased, letters a–z only. The server's
 * ONE copy; the browser's is `normaliseSurname` (auth-identity.js), held equal by surname-parity.test.mjs.
 *  @param {string} fullName @returns {string} */
function surnameCore(fullName) { return fullName.split(' ').slice(1).join('').toLowerCase().replace(/[^a-z]/g, ''); }

/**
 * The Firebase Auth email for a teamMembers name. Must stay in sync with nameToEmail() in auth-identity.js AND
 * `memberEmailFor` in firestore.rules — a mismatch with the rules copy locks that member out.
 * @param {string} fullName - e.g. "G. Miller" → "g.miller@myb-roster.local"
 */
function nameToEmail(fullName) {
    const initial = fullName.split(' ')[0].replace(/[^a-zA-Z]/g, '').toLowerCase();
    return `${initial}.${surnameCore(fullName)}@myb-roster.local`;
}

/**
 * The default Firebase Auth password for a teamMembers name. Firebase requires 6 characters, so a short surname is
 * padded by repeating itself.
 * @param {string} fullName - e.g. "G. Miller" → "miller", "N. Tuck" → "tucktu"
 */
function nameToPassword(fullName) {
    const surname = surnameCore(fullName);
    // An empty surname cannot be padded: a clear error rather than '' sent to Firebase.
    if (!surname) throw new Error(`no usable surname in "${fullName}"`);
    return surname.length >= 6 ? surname : surname.padEnd(6, surname);
}

/**
 * Do an upload's leading bytes match the type its filename claims? Keeps a mislabelled or spoofed file from reaching
 * Storage or the AI parser. PDF starts "%PDF-"; DOCX is a ZIP, "PK\x03\x04".
 * @param {Buffer} buf - decoded file bytes
 * @param {'pdf'|'docx'} fileType - the type claimed by the extension
 * @returns {boolean} true when the signature matches the claimed type
 */
function fileSignatureMatches(buf, fileType) {
    if (!buf || buf.length < 4) return false;
    if (fileType === 'pdf') {
        return buf.length >= 5 &&
            buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2D;
    }
    if (fileType === 'docx') {
        return buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04;
    }
    return false;
}

// Nothing is re-exported from another module, so no name has two homes.

module.exports = {
    normaliseShift,
    readPrintedCell,
    ACROSS_DAYS,
    fileSignatureMatches,
    buildWeekDates,
    extractAIJson,
    HEADER_TO_INDEX,
    headerToDayIndex,
    mapColumnHeadersToDates,
    memberRows,
    buildSafeEntries,
    applyColumnScanCrossCheck,
    normaliseScanValue,
    reviewLabel,
    parseStrictIsoDate,
    isPayCutoffDay,
    nameToEmail,
    nameToPassword,
    surnameCore,
};
