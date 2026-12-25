/**
 * functions/index.js — the COMPOSITION ROOT of the Cloud Functions. Its exports are the deploy surface; the deploy runs
 * `--force`, so removing an export DELETES that function.
 *
 * One endpoint is defined here — parseRosterPDF: the weekly roster PDF → each person's shifts for review; it writes
 * nothing (the admin approves and the browser writes). Contract: .claude/rules/roster-import.md. Every other endpoint
 * comes from a domain builder (documents.js, auth-endpoints.js) given the shared infrastructure here, so no domain owns
 * a second copy of a guarded literal.
 *
 * Tests: index-endpoints.test.mjs, functions-surface.test.mjs, roster-prompt-parity.test.mjs (no second prompt here).
 */

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret }  = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
// M8: @anthropic-ai/sdk, mammoth and web-push are LAZY-required inside the one function that needs each, so the others'
// cold starts do not pay for them.
const {
    buildWeekDates,
    extractAIJson,
    mapColumnHeadersToDates,
    buildSafeEntries,
    applyColumnScanCrossCheck,
    parseStrictIsoDate,
    fileSignatureMatches,
    headerToDayIndex,
} = require('./roster-parse-helpers');
const { applySundayScanCorrections, settleDisputedSundays } = require('./roster-sunday-repair');
const { extractRosterGeometry, applyGeometryWitness, geometryCoverage, awaitGeometryWithin, settledGeometry } = require('./roster-geometry');
const { buildCellTable, readGridWeek } = require('./roster-grid-read');
const { buildPdfPrompt, MODEL_REQUEST, DECLINED_ERROR, repeatedMembers } = require('./roster-prompt');
const { checkSheetWeek } = require('./roster-week-heading');
const { ROSTER_GRADES, wrongGradeMessage } = require('./roster-sheet-grade');
const { requireAdmin, headerText, readRawBody: readCappedBody } = require('./request-helpers');
const { londonIsoDate }          = require('./london-clock');
const { buildDocumentEndpoints } = require('./documents');
const { buildAuthEndpoints }     = require('./auth-endpoints');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');
const rosterMembers = require('./roster-members.json');

initializeApp();

const HUDDLE_SECRET      = defineSecret('HUDDLE_SECRET');
const ANTHROPIC_API_KEY  = defineSecret('ANTHROPIC_API_KEY');
const VAPID_PRIVATE_KEY  = defineSecret('VAPID_PRIVATE_KEY');


// Safe to expose; it must match the private key in Secret Manager AND notif.js (sw-asset-check.test.mjs).
const VAPID_PUBLIC_KEY = 'BDycpNlvciF7kfUv3yxSQ0iRzWdi3BDZipNf-vk7QYaOSsbbIgb5FRSW9GrJlZJlmThoyQrbK0t9sd3hEdmhgSg';

// CANONICAL staff-facing URL; no trailing slash, because the payloads append `/#huddle` and `/paycalc.html`. It only
// sets a payload's path + hash: each device's service worker discards the origin and re-bases the page onto its OWN
// registration scope (service-worker.js), so a tap lands on whichever origin the app was installed from.
const STAFF_SITE_URL = 'https://myb-roster.web.app';

// The CORS allowlist of EVERY endpoint a browser calls, despite the name. Each endpoint's own check is the real
// control; this is defence-in-depth. Add any new hosting domain here, with the API key's referrer allowlist (CLAUDE.md
// → Project identity).
const ADMIN_FUNCTION_ORIGINS = [
    'https://garethdavidmiller.github.io',
    'https://myb-roster.web.app',
    'https://myb-roster.firebaseapp.com',
];

// Upload size caps, for both HTTP handlers.
const MAX_FILE_BYTES       = 20 * 1024 * 1024; // decoded file cap — GENERATED from doc-upload.js MAX_UPLOAD_MB
                                               // (npm run generate:copies). The roster form stops lower, for the
                                               // phone's memory (operations-roster-upload.js → MAX_ROSTER_PDF_MB)
// The request body is that file in base64 (four bytes for three) and its JSON wrapper, so it follows the file cap. The
// platform has a limit of its own on a request (32 MB): check it before raising MAX_UPLOAD_MB.
const MAX_RAW_BODY_BYTES   = Math.ceil(MAX_FILE_BYTES / 3) * 4 + 1024 * 1024;
const MAX_HUDDLE_HTML_CHARS = 200_000;         // converted-DOCX htmlContent cap (ingest path — Admin SDK,
                                               // bypasses rules; intentionally STRICTER than the browser
                                               // cap of 250000 in firestore.rules)

// Firestore write errors that can arrive AFTER the server committed — COMMIT-AMBIGUOUS. On these the just-uploaded
// Storage object must not be deleted: that would leave a committed doc pointing at nothing. The Admin SDK raises
// numeric gRPC codes; the strings are for safety. The browser's own list (documents-client.js) does not count `aborted`.
const _RETRIABLE_FIRESTORE_CODES = new Set([
    4, 10, 13, 14, 'deadline-exceeded', 'aborted', 'internal', 'unavailable',
    'DEADLINE_EXCEEDED', 'ABORTED', 'INTERNAL', 'UNAVAILABLE',
]);
/** @param {any} err */
const _isRetriableFirestoreError = (err) => _RETRIABLE_FIRESTORE_CODES.has(err && err.code);

// How long after a roster upload ARRIVES the model call must be over, every attempt and the SDK's waits between them.
// The SDK's default is ten minutes per attempt, and the PLATFORM ends this function at 120 s, so the admin would never
// see this handler's answer. It leaves room for the geometry re-wait (GEOMETRY_WAIT_BUDGET_MS) and the reply, and is
// far above an ordinary read (~15 s).
const PARSE_MODEL_DEADLINE_MS = 100_000;

/**
 * `readRawBody` (./request-helpers.js) with this file's cap: null once it has sent the 413/400 itself.
 * @param {import('express').Request} req @param {import('express').Response} res @param {string} logTag
 * @returns {Promise<string|null>}
 */
const readRawBody = (req, res, logTag) => readCappedBody(req, res, logTag, MAX_RAW_BODY_BYTES);

// ── Document-and-notification domain (documents.js) ──
// The generated roster rides in for the pay reminder: an audience never taken from a request.
Object.assign(exports, buildDocumentEndpoints({
    HUDDLE_SECRET, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL,
    readRawBody, isRetriableFirestoreError: _isRetriableFirestoreError,
    // Today's London date as {year, month (0-based), day}, from the one derivation.
    nowInLondon: () => { const [year, month, day] = londonIsoDate(Date.now()).split('-').map(Number); return { year, month: month - 1, day }; },
    MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS,
    ADMIN_FUNCTION_ORIGINS, rosterMembers,
}));


// ── parseRosterPDF ──
/**
 * Why the request's week or roster type cannot be used, in the 400's words — or null.
 * @param {string} weekEnding @param {string} rosterType @returns {string|null}
 */
function requestProblem(weekEnding, rosterType) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekEnding)) return 'Missing or invalid X-Week-Ending header (expected YYYY-MM-DD)';
    // A strict round-trip: JS normalises impossible dates (2025-02-29 → 2025-03-01) instead of returning NaN.
    const saturday = parseStrictIsoDate(weekEnding);
    if (!saturday) return 'X-Week-Ending is not a valid calendar date';
    // The day-date mapping depends on it.
    if (saturday.getUTCDay() !== 6) return 'X-Week-Ending must be a Saturday';
    if (!Object.hasOwn(ROSTER_GRADES, rosterType)) return 'X-Roster-Type must be cea, ces, or dispatcher';
    return null;
}

/**
 * The PDF in the request body, as bytes and as clean base64 — or the refusal to answer with.
 * @param {string} body @returns {{ pdf: Buffer, base64: string } | { status: number, error: string }}
 */
function decodePdf(body) {
    if (!body) return { status: 400, error: 'Request body is empty' };
    // Buffer.from silently ignores invalid characters rather than throwing.
    const base64 = body.replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { status: 400, error: 'Body must be valid base64' };
    const pdf = Buffer.from(base64, 'base64');
    if (pdf.length === 0) return { status: 400, error: 'Decoded PDF is empty' };
    // The bytes must be a PDF ("%PDF-") before an AI call is spent on them.
    if (!fileSignatureMatches(pdf, 'pdf')) return { status: 400, error: 'Uploaded file is not a valid PDF' };
    if (pdf.length > MAX_FILE_BYTES) return { status: 413, error: `File exceeds ${MAX_FILE_BYTES / (1024 * 1024)} MB limit` };
    return { pdf, base64 };
}

/** Which of the two paths this read takes, for the log — the line to read first when the grid read goes quiet.
 *  @param {ReturnType<typeof buildCellTable>} cellTable @param {string} rosterType */
function pathLine(cellTable, rosterType) {
    if (cellTable.usable) return `[parseRosterPDF] geometry placed all ${cellTable.rows.length} ${rosterType} rows${cellTable.offSheet.length ? ` (${cellTable.offSheet.length} not on this sheet)` : ''} — read from the cells, no AI`;
    const shared = cellTable.shared?.length ? `; one row matched by ${cellTable.shared.join(', ')}` : '';
    return `[parseRosterPDF] geometry cannot place every ${rosterType} row (${cellTable.reason}; ${cellTable.unmatched.length} unmatched${shared}) — the AI is reading the PDF`;
}

/**
 * What a failed model call says to the admin.
 * @param {unknown} err @param {boolean} outOfTime  the call's own deadline passed @returns {string}
 */
function modelFailure(err, outOfTime) {
    if (err instanceof SyntaxError) return 'The AI returned an unreadable response — please try again';
    if (outOfTime) return 'The AI service did not answer in time — please try again in a moment';
    const status = fieldsOf(err).status;
    // A REFUSAL IS NOT AN OUTAGE: a retired model id, a rejected setting or a bad key fails identically every time, so
    // "try again in a moment" cannot work. 408/409/429 are the 4xx the SDK retries.
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500 && ![408, 409, 429].includes(status)) {
        return `The AI service refused the request (HTTP ${status}), so trying again will not help — the function log says why`;
    }
    return 'Could not reach the AI service — please try again in a moment';
}

/**
 * Ask the model for the roster, and read its JSON (unvalidated: each layer after checks what it reads) — or the
 * sentence for the admin when there is no answer.
 * @param {string} pdfBase64 @param {string[]} names
 * @param {number} receivedAt  when the request arrived: the deadline counts from there
 * @returns {Promise<{ parsed?: any, error?: string }>}  one of the two
 */
async function askModel(pdfBase64, names, receivedAt) {
    /** @type {AbortSignal|null} */
    let deadline = null;
    try {
        const { Anthropic } = require('@anthropic-ai/sdk'); // M8: lazy-loaded here only
        const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
        // ONE deadline for the whole call: the SDK checks the signal before, during and between attempts, so quick
        // failures are still retried inside it.
        deadline = AbortSignal.timeout(Math.max(1_000, PARSE_MODEL_DEADLINE_MS - (Date.now() - receivedAt)));

        // The document itself: extracting text first destroys the table and misaligns day columns.
        /** @type {import('@anthropic-ai/sdk/resources/messages').ContentBlockParam[]} */
        const content = [
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
            { type: 'text', text: buildPdfPrompt(names) },
        ];
        const message = await client.messages.create(
            { ...MODEL_REQUEST, messages: [{ role: 'user', content }] }, { signal: deadline });

        // A decline is an HTTP 200 with no text (DECLINED_ERROR says why it is reported as one).
        if (message.stop_reason === 'refusal') {
            console.error('[parseRosterPDF] The model declined:', message.stop_details?.category || 'no category');
            return { error: DECLINED_ERROR };
        }

        // The first TEXT block, not content[0]: a leading non-text block (e.g. thinking) would yield ''.
        const responseText = (message.content.find(b => b.type === 'text') || {}).text || '';
        console.log(`[parseRosterPDF] Claude response length: ${responseText.length}`);

        return { parsed: extractAIJson(responseText) };
    } catch (err) {
        console.error('[parseRosterPDF] Claude AI call failed:', fieldsOf(err).message);
        return { error: modelFailure(err, !!deadline?.aborted) };
    }
}

/**
 * Why the model's answer cannot be used, before any cell of it is read — or null.
 * @param {any} parsed  the model's JSON @param {string[]} dates @returns {string|null}
 */
function answerProblem(parsed, dates) {
    if (!parsed || !Array.isArray(parsed.parsed) || !Array.isArray(parsed.columnHeaders)) return 'The AI returned an unexpected format — please try again';
    // `columnDates` feeds the log line and nothing else: `buildSafeEntries` assigns every date.
    const { columnDates, error } = mapColumnHeadersToDates(parsed.columnHeaders, dates);
    if (error !== null) {   // null exactly when every header mapped (its JSDoc)
        console.error(`[parseRosterPDF] Column mapping error: ${error}`);
        return error;
    }
    console.log(`[parseRosterPDF] Columns: ${parsed.columnHeaders.join(', ')} → ${columnDates.join(', ')}`);
    return null;
}

/** What the geometry witness could not check, and which rows it refused — for the log.
 *  @param {ReturnType<typeof applyGeometryWitness>} geoStats @param {string|undefined} reason */
function logWitness(geoStats, reason) {
    if (geoStats.status !== 'complete') {
        console.warn(`[parseRosterPDF] geometry witness ${geoStats.status}: ${geoStats.checked}/${geoStats.total} members matched`
            + (geoStats.unmatched.length ? ` — unmatched: ${geoStats.unmatched.join(', ')}` : '')
            + (reason ? ` (${reason})` : ''));
    }
    if (geoStats.refused.length) console.warn(`[parseRosterPDF] geometry witness REFUSED ${geoStats.refused.length} row(s): ${geoStats.refused.map(r => r.memberName).join(', ')}`);
}

/**
 * Cross-check status for the review UI: 'complete' — every member was checked against the column re-read; 'partial' —
 * some were; 'unavailable' — the AI omitted or garbled columnScan, so the independent check never ran (fail-open must
 * not be invisible). A grid read answers 'not-applicable' (`gridRead`).
 * `checked` and `total` are both counted over safeEntries, never the filtered rows: mixing them lets a hallucinated row
 * push the ratio to 'complete' while a real member went unchecked.
 * @param {{ checked: number, total: number }} stats
 */
function crossCheckStatus({ checked, total }) {
    const status = checked === 0 ? 'unavailable' : checked >= total ? 'complete' : 'partial';
    if (status !== 'complete') console.warn(`[parseRosterPDF] column cross-check ${status}: ${checked}/${total} members covered`);
    return status;
}

/**
 * One read of the sheet, by either path, before the PDF's own grid has judged it.
 * @typedef {object} RosterRead
 * @property {import('./roster-parse-helpers').SafeEntry[]} safeEntries
 * @property {string} crossCheck  `crossCheckStatus`, or 'not-applicable'
 * @property {Record<string, any>} choices  two candidate readings for a flagged cell, keyed "memberName|date"
 * @property {string[]} duplicateMembers  each member the model listed more than once: one row stood
 * @property {(geoStats: ReturnType<typeof applyGeometryWitness>) => void} settle  what waits for the grid's verdict
 */

/**
 * The week as its own cells print it: no model, so nothing to cross-check ('unavailable' would send the admin to
 * double-check by hand exactly where the grid placed each day).
 * @param {ReturnType<typeof buildCellTable>['rows']} rows @param {string[]} dates @returns {RosterRead}
 */
function gridRead(rows, dates) {
    const safeEntries = readGridWeek(rows, dates);
    // A count, never a cell: beside a name and a date, an absence's printed code is its REASON, which is never stored.
    const unread = safeEntries.flatMap(e => Object.values(e.shifts)).filter(v => v.startsWith('UNKNOWN|')).length;
    console.log(`[parseRosterPDF] ${unread} of ${rows.length * dates.length} cells empty or not recognised — sent to review`);
    return { safeEntries, crossCheck: 'not-applicable', choices: {}, duplicateMembers: [], settle() {} };
}

/**
 * The AI's read of the whole PDF, checked against its own second reads — or the sentence for the admin.
 * @param {string} pdfBase64 @param {string[]} names @param {string[]} dates @param {number} receivedAt
 * @returns {Promise<RosterRead | { error: string }>}
 */
async function modelRead(pdfBase64, names, dates, receivedAt) {
    const answer = await askModel(pdfBase64, names, receivedAt);
    const error = answer.error ?? answerProblem(answer.parsed, dates);
    if (error !== null) return { error };
    const { parsed } = answer;

    // A day the model did not report, or reported as BLANK, is resolved by COLUMN (blankCellMeaning).
    const safeEntries = buildSafeEntries(parsed.parsed, parsed.columnHeaders, dates);
    if (safeEntries.length === 0) return { error: 'The AI found no recognisable staff members — check the roster type is correct and try again' };

    // ── The row read against the column scan ── the GENERAL day-shift defence. ⚠️ MUST run BEFORE the Sunday
    // corrections: a lazily copied columnScan mirrors the raw row read and, run after, would REVERSE a correct Case-A
    // repair.
    const stats = applyColumnScanCrossCheck(safeEntries, parsed.columnScan, parsed.columnHeaders, dates);

    // ── The Sunday scan ── blank-misread-as-Monday (Case A) and RDW-stripped (Case B). Through headerToDayIndex, the
    // one header rule every layer uses: an exact "sun"/"sunday" test would switch the repair off for a dated header
    // ("Sun 30/08"). A Sunday it cannot repair is settled after the grid. The cross-check's picks go in too: a row the
    // repair moves takes its picks with it.
    const hasSundayColumn = parsed.columnHeaders.some((/** @type {unknown} */ h) => headerToDayIndex(h) === 0);
    const disputedSundays = applySundayScanCorrections(safeEntries, parsed.sundayScan, hasSundayColumn, dates, stats.choices);

    // DO NOT send an unmarked plain-time Sunday to review: real rosters never mark a worked Sunday, and it would feed
    // the client's circuit breaker an UNKNOWN where the strongest drift evidence is (.claude/rules/roster-import.md).

    return {
        safeEntries,
        crossCheck: crossCheckStatus(stats),
        choices: stats.choices || {},
        duplicateMembers: repeatedMembers(parsed.parsed, names),
        settle: geoStats => { settleDisputedSundays(safeEntries, disputedSundays, geoStats, dates, parsed.sundayScan); },
    };
}

/**
 * POST /parseRosterPDF — from the roster upload card (operations-roster-upload.js). Reads the cells of the PDF's own drawn
 * grid by fixed rules where it places every member (roster-grid-read.js), or else has the AI read the PDF, and returns
 * each recognised member's shifts for the week. Writes NOTHING to Firestore.
 *
 * Request headers:
 *   Authorization:    Bearer <Firebase-ID-token>  (admin custom claim required)
 *   Content-Type:     text/plain
 *   X-Week-Ending:    YYYY-MM-DD  (must be a Saturday — the last day of the roster week)
 *   X-Roster-Type:    cea | ces | dispatcher
 * Request body: raw base64 PDF (as ingestHuddle — avoids JSON size limits).
 * Success response (200):
 *   {
 *     weekEnding:  "2026-04-04",
 *     rosterType:  "cea",
 *     dates:       ["2026-03-29", ..., "2026-04-04"],   // Sun → Sat
 *     sheetWeek:   "match" | "unread",   // whether the sheet's own printed week could be checked
 *     crossCheck, missingMembers, duplicateMembers, choices, geometry, geometryRefused,   // the review's evidence
 *     parsed: [
 *       { memberName: "A. Person", shifts: { "2026-03-29": "RD", "2026-03-30": "05:30-11:30", ... } },
 *       ...
 *     ]
 *   }
 */
exports.parseRosterPDF = onRequest(
    {
        secrets:        [ANTHROPIC_API_KEY],
        region:         REGION,
        cors:           ADMIN_FUNCTION_ORIGINS,
        timeoutSeconds: 120,            // the model call is held to PARSE_MODEL_DEADLINE_MS inside this
        memory:         '512MiB',       // a 20 MB PDF held as base64 and bytes, plus the pdfjs grid read
        concurrency:    1,              // one file at a time in each copy: two at the size limit together would not fit in its memory
    },
    async (req, res) => {
        // PARSE_MODEL_DEADLINE_MS counts from here.
        const receivedAt = Date.now();

        if (req.method !== 'POST') {
            res.status(405).json({ error: 'Method not allowed' });
            return;
        }

        if (!(await requireAdmin(req, res, 'parseRosterPDF'))) return;

        const weekEnding = headerText(req, 'x-week-ending').trim();
        const rosterType = headerText(req, 'x-roster-type').trim().toLowerCase();

        const badRequest = requestProblem(weekEnding, rosterType);
        if (badRequest) {
            res.status(400).json({ error: badRequest });
            return;
        }

        // Size-capped before it is decoded, which could OOM the instance.
        const base64Content = await readRawBody(req, res, 'parseRosterPDF');
        if (base64Content === null) return;   // helper already sent the 413/400 response

        const upload = decodePdf(base64Content);
        if ('error' in upload) {
            res.status(upload.status).json({ error: upload.error });
            return;
        }
        console.log(`[parseRosterPDF] PDF size: ${upload.pdf.length} bytes`);

        // dates[0] Sunday … dates[6] the Saturday weekEnding.
        const dates = buildWeekDates(weekEnding);

        // Only this roster type's names, so the AI cannot match a CES name in a CEA document (or vice versa).
        /** @type {Record<string, unknown>} keyed by the header the caller sent, so any key may be asked */
        const STAFF_NAMES = rosterMembers;

        const relevantNames = STAFF_NAMES[rosterType];
        if (!Array.isArray(relevantNames) || relevantNames.length === 0) {
            res.status(400).json({ error: `The server has no staff list for this roster type (${rosterType}), so nothing was read. Tell whoever looks after the app’s code.` });
            return;
        }

        // ── The geometry read (roster-geometry.js) ──
        // When it places every member the week is read from its cells and no model is asked. It cannot fail the request:
        // extraction does not throw and the wait is bounded, so an unreadable grid falls through to the AI.
        const geometryPromise = extractRosterGeometry(upload.pdf);
        const geometryEarly = await awaitGeometryWithin(geometryPromise);
        const cellTable = buildCellTable(geometryEarly, relevantNames);
        console.log(pathLine(cellTable, rosterType));

        // ── Is it the sheet the admin chose: whose names it prints (roster-sheet-grade.js), and its own week, from its
        // printed heading (roster-week-heading.js) ──
        // A whole week out is the one misplacement the day-drift layers cannot see. Refused here, before the read (or
        // below, if the wait gave up first), and always before anything is written; an unreadable heading goes on, is
        // logged, and the review says so (`sheetWeek`).
        /** @type {'match'|'mismatch'|'unread'} */ let sheetWeek = 'unread';
        const refusedAsWrongSheet = (/** @type {import('./roster-geometry').RosterGeometry|null|undefined} */ geo) => {
            const wrongGrade = wrongGradeMessage(geo, STAFF_NAMES, rosterType);
            if (wrongGrade) {
                console.warn(`[parseRosterPDF] REFUSED: ${wrongGrade}`);
                res.status(409).json({ error: wrongGrade });
                return true;
            }
            const check = checkSheetWeek(geo, weekEnding);
            sheetWeek = check.status;
            console[check.status === 'match' ? 'log' : 'warn'](`[parseRosterPDF] ${check.note}`);
            if (check.status === 'mismatch') res.status(409).json({ error: check.message, sheetWeekEnding: check.sheetWeek });
            return check.status === 'mismatch';
        };
        if (refusedAsWrongSheet(geometryEarly)) return;

        const read = cellTable.usable
            ? gridRead(cellTable.rows, dates)
            : await modelRead(upload.base64, relevantNames, dates, receivedAt);
        if ('error' in read) {
            res.status(502).json({ error: read.error });
            return;
        }
        const { safeEntries } = read;

        // ── THE FINAL GATE: the PDF's own grid (roster-geometry.js) ──
        // Runs LAST, on the repaired row; the only check not from the model. A claim in a physically EMPTY cell is
        // REFUSED; it only ever turns a value into UNKNOWN, so it cannot reverse a repair. It fails open, and says so
        // in the response: a fail-open the admin cannot see is no defence.
        // ASK AGAIN IF THE EARLY WAIT GAVE UP, AND ONLY THEN: extraction is still running, and reusing the
        // `wait-timeout` object would lose the witness on a slow PDF (`settledGeometry`).
        // It runs on a grid read too, where it should refuse NOTHING: a refusal there means the halves disagree.
        const geometry = await settledGeometry(geometryEarly, geometryPromise);
        // That early wait read no names and no heading either.
        if (geometry !== geometryEarly && refusedAsWrongSheet(geometry)) return;
        const geoStats = applyGeometryWitness(safeEntries, geometry, dates, read.choices);
        read.settle(geoStats);
        logWitness(geoStats, geometry.reason);

        // The AI can hallucinate a name not in the prompt list.
        const knownNamesSet = new Set(relevantNames);
        const filteredEntries = safeEntries.filter(e => knownNamesSet.has(e.memberName));
        if (filteredEntries.length < safeEntries.length) {
            const dropped = safeEntries.filter(e => !knownNamesSet.has(e.memberName)).map(e => e.memberName);
            console.warn(`[parseRosterPDF] Dropped ${dropped.length} unknown member(s): ${dropped.join(', ')}`);
        }

        if (filteredEntries.length === 0) {
            // Success would show a blank review table, as if the roster were empty.
            res.status(502).json({ error: 'The AI returned only unrecognised names — check the roster type is correct and try again' });
            return;
        }

        console.log(`[parseRosterPDF] Returning ${filteredEntries.length} parsed members for week ${weekEnding}`);

        // A known member the read never gave is invisible in the review. ADVISORY: it can be a legitimate absence (a
        // leaver, a new starter, someone printed on a different page), so the admin judges against the PDF.
        const returnedNames = new Set(filteredEntries.map(e => e.memberName));
        const missingMembers = relevantNames.filter(n => !returnedNames.has(n));
        if (missingMembers.length) console.warn(`[parseRosterPDF] ${missingMembers.length} roster member(s) absent from the read: ${missingMembers.join(', ')}`);

        res.status(200).json({
            weekEnding,
            rosterType,
            dates,
            sheetWeek,
            crossCheck: read.crossCheck,
            missingMembers,
            duplicateMembers: read.duplicateMembers,
            choices: read.choices,
            // Whether the witness ran, and which rows it refused: those start unticked in the review
            // (roster-alignment.js). COUNTED OVER THE ROWS THE ADMIN WILL SEE: a hallucinated name has no physical row,
            // so it would turn a fully-checked review into a "1 of 2" banner. `geometryCoverage` says why recounting
            // here is safe.
            geometry: { ...geometryCoverage(geoStats, filteredEntries.map(e => e.memberName)),
                pagesRead: geometry.pagesRead, pagesRejected: geometry.pagesRejected },
            // Only rows that survived the name filter: any other must not be counted by the review's breaker.
            geometryRefused: geoStats.refused.map(r => r.memberName).filter(n => knownNamesSet.has(n)),
            parsed: filteredEntries,
        });
    }
);

// ── The ACCOUNT-AND-CREDENTIAL domain (auth-endpoints.js) ──
Object.assign(exports, buildAuthEndpoints({
    VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL, ADMIN_FUNCTION_ORIGINS,
}));


