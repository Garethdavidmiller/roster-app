/**
 * functions/index.js — the COMPOSITION ROOT of the Cloud Functions. Its exports are the deploy surface
 * (functions-surface.test.mjs pins every name); the Functions deploy runs `--force`, so removing an export
 * DELETES that function.
 *
 * One endpoint is defined here — parseRosterPDF: the weekly roster PDF → each person's shifts for review; it
 * writes nothing (the admin approves and the browser writes). EXECUTED by index-endpoints.test.mjs;
 * roster-prompt-parity.test.mjs reads the PDF-path prompt from roster-prompt.js, and this file only to prove
 * it holds no second copy. Contract: .claude/rules/roster-import.md.
 *
 * Every other endpoint comes from a domain builder (documents.js, auth-endpoints.js) given the
 * shared infrastructure here, so no domain owns a second copy of a guarded literal.
 *
 * Secrets (Secret Manager): HUDDLE_SECRET, ANTHROPIC_API_KEY, VAPID_PRIVATE_KEY. Deploy: push to main; GitHub
 * Actions deploys.
 */

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret }  = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
// M8: @anthropic-ai/sdk, mammoth and web-push are LAZY-required inside the one function that each
// needs, so a cold start of a function that does not use them (e.g. setupRosterAuth) does not pay
// their load cost. Below: only what parseRosterPDF uses; each domain imports its own helpers.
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
const { buildPdfPrompt, buildCellTable, buildCellPrompt, reviewBlankReadsOfFilledCells, reviewRestReadsOfEmptyCells,
    MODEL_REQUEST, DECLINED_ERROR, repeatedMembers } = require('./roster-prompt');
const { checkSheetWeek } = require('./roster-week-heading');
const { DAY_LABELS: CELL_DAY_LABELS } = require('./cell-day-rules');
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


// VAPID public key — safe to expose, matches the private key stored in Secret Manager.
// Staff browsers use this to encrypt push payloads so only this server can read them.
const VAPID_PUBLIC_KEY = 'BDycpNlvciF7kfUv3yxSQ0iRzWdi3BDZipNf-vk7QYaOSsbbIgb5FRSW9GrJlZJlmThoyQrbK0t9sd3hEdmhgSg';

// Staff-facing URL — change here when the domain changes, push payloads update automatically.
// CANONICAL: Firebase Hosting at the bare web.app origin (no sub-path). The GitHub Pages mirror is
// closed (mirror-gate.js). This only sets the payload's path + hash: each device's service
// worker discards the origin and re-bases the page onto its OWN registration scope (notificationclick,
// service-worker.js), so a tap lands on whichever origin the app was installed from.
// No trailing slash: the payloads (push-notices.js `hashPath`, pay-reminder.js) append `/#huddle` and `/paycalc.html`.
const STAFF_SITE_URL = 'https://myb-roster.web.app';

// The browser origins this app is served from — the CORS allowlist of EVERY endpoint a browser calls
// (the admin endpoints, the document links, the public reset-request doorbell), despite the
// name. Each endpoint's own check is the real control (an ID token and claim, or the doorbell's own
// limits); this is defence-in-depth against an arbitrary origin trying a call.
// Add any new hosting domain here, with the API key's referrer allowlist (CLAUDE.md → Project identity).
const ADMIN_FUNCTION_ORIGINS = [
    'https://garethdavidmiller.github.io',
    'https://myb-roster.web.app',
    'https://myb-roster.firebaseapp.com',
];

// Upload size caps — named once, for both HTTP handlers.
const MAX_RAW_BODY_BYTES   = 28 * 1024 * 1024; // base64 request-body cap (bypasses JSON limit)
const MAX_FILE_BYTES       = 20 * 1024 * 1024; // decoded file cap — GENERATED from doc-upload.js MAX_UPLOAD_MB
                                               // (npm run generate:copies), as are storage.rules' three caps.
                                               // The roster upload form stops lower, for the phone's memory
                                               // (operations-roster-upload.js → MAX_ROSTER_PDF_MB says why)
const MAX_HUDDLE_HTML_CHARS = 200_000;         // converted-DOCX htmlContent cap (ingest path — Admin SDK,
                                               // bypasses rules; intentionally STRICTER than the browser
                                               // manual-upload cap of 250000 in firestore.rules huddles block)

// Firestore write errors that can be raised AFTER the server actually committed (a timeout/transport
// blip) — COMMIT-AMBIGUOUS. On these the Function must not delete the just-uploaded Storage object
// (that would orphan a committed doc pointing at nothing). The Admin SDK raises numeric gRPC codes;
// string forms are included for safety. Mirrors documents-client.js.
const _RETRIABLE_FIRESTORE_CODES = new Set([
    4, 10, 13, 14, 'deadline-exceeded', 'aborted', 'internal', 'unavailable',
    'DEADLINE_EXCEEDED', 'ABORTED', 'INTERNAL', 'UNAVAILABLE',
]);
/** @param {any} err */
const _isRetriableFirestoreError = (err) => _RETRIABLE_FIRESTORE_CODES.has(err && err.code);

// How long after a roster upload ARRIVES the model call must be over — every attempt, and the SDK's
// waits between them (functions-core-7). The SDK's default is ten minutes per attempt inside a
// function the platform ends at 120 s, so a stalled model would be killed by the PLATFORM and the admin
// would see "Unexpected error" instead of this handler's answer. Sized to leave the geometry re-wait
// (GEOMETRY_WAIT_BUDGET_MS) and the reply inside the limit, and far above an ordinary read (~15 s).
// index-endpoints.test.mjs checks both directions.
const PARSE_MODEL_DEADLINE_MS = 100_000;

/**
 * The raw base64 request body, size-capped at MAX_RAW_BODY_BYTES before it is decoded (`readRawBody`,
 * ./request-helpers.js, where the reasoning is). Shared by ingestHuddle and parseRosterPDF; on a
 * failure it has sent the 413/400 itself and answers null.
 * @param {import('express').Request} req @param {import('express').Response} res @param {string} logTag
 * @returns {Promise<string|null>}
 */
const readRawBody = (req, res, logTag) => readCappedBody(req, res, logTag, MAX_RAW_BODY_BYTES);

// ── Document-and-notification domain — functions/documents.js ── built with the shared
// infrastructure, so the VAPID public key literal and STAFF_SITE_URL keep their one guarded home here.
// The re-export names are the deploy contract. The generated roster rides in for the pay reminder (an
// audience never taken from a request).
Object.assign(exports, buildDocumentEndpoints({
    HUDDLE_SECRET, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL,
    readRawBody, isRetriableFirestoreError: _isRetriableFirestoreError,
    // Today's London date as {year, month (0-based), day}: londonIsoDate, one derivation (functions-core-8).
    nowInLondon: () => { const [year, month, day] = londonIsoDate(Date.now()).split('-').map(Number); return { year, month: month - 1, day }; },
    MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS,
    ADMIN_FUNCTION_ORIGINS, rosterMembers,
}));


// ============================================================================
// parseRosterPDF
// ============================================================================
/**
 * Why the request's week or roster type cannot be used, in the 400's words — or null.
 * @param {string} weekEnding @param {string} rosterType @returns {string|null}
 */
function requestProblem(weekEnding, rosterType) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekEnding)) return 'Missing or invalid X-Week-Ending header (expected YYYY-MM-DD)';
    // Also a strict round-trip calendar check: JS normalises impossible dates (e.g. 2025-02-29 → 2025-03-01)
    // instead of returning NaN, so the format check alone would accept one.
    const saturday = parseStrictIsoDate(weekEnding);
    if (!saturday) return 'X-Week-Ending is not a valid calendar date';
    // Roster weeks always end on Saturday — validated so the day-date mapping is correct.
    if (saturday.getUTCDay() !== 6) return 'X-Week-Ending must be a Saturday';
    if (!['cea', 'ces', 'dispatcher'].includes(rosterType)) return 'X-Roster-Type must be cea, ces, or dispatcher';
    return null;
}

/**
 * The PDF in the request body, as bytes and as clean base64 — or the refusal to answer with.
 * @param {string} body @returns {{ pdf: Buffer, base64: string } | { status: number, error: string }}
 */
function decodePdf(body) {
    if (!body) return { status: 400, error: 'Request body is empty' };
    // Buffer.from(..., 'base64') silently ignores invalid characters rather than throwing, so an
    // explicit charset check is the only real guard against garbage being sent to the AI.
    const base64 = body.replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { status: 400, error: 'Body must be valid base64' };
    const pdf = Buffer.from(base64, 'base64');
    if (pdf.length === 0) return { status: 400, error: 'Decoded PDF is empty' };
    // Confirm the decoded bytes are actually a PDF (magic-byte "%PDF-") before spending an AI call on
    // them — rejects a mislabelled or non-PDF upload.
    if (!fileSignatureMatches(pdf, 'pdf')) return { status: 400, error: 'Uploaded file is not a valid PDF' };
    if (pdf.length > MAX_FILE_BYTES) return { status: 413, error: `File exceeds ${MAX_FILE_BYTES / (1024 * 1024)} MB limit` };
    return { pdf, base64 };
}

/** Which of the two paths this read takes, for the log — the line to read first when the geometry path goes quiet.
 *  @param {ReturnType<typeof buildCellTable>} cellTable @param {string} rosterType */
function pathLine(cellTable, rosterType) {
    if (cellTable.usable) return `[parseRosterPDF] geometry placed all ${cellTable.rows.length} ${rosterType} rows — the model is normalising cells, not reading a table`;
    const shared = cellTable.shared?.length ? `; one row matched by ${cellTable.shared.join(', ')}` : '';
    return `[parseRosterPDF] geometry cannot place every ${rosterType} row (${cellTable.reason}; ${cellTable.unmatched.length} unmatched${shared}) — reading the PDF as before`;
}

/**
 * What a failed model call says to the admin.
 * @param {unknown} err @param {boolean} outOfTime  the call's own deadline passed @returns {string}
 */
function modelFailure(err, outOfTime) {
    if (err instanceof SyntaxError) return 'The AI returned an unreadable response — please try again';
    if (outOfTime) return 'The AI service did not answer in time — please try again in a moment';
    // The SDK's HTTP status, when the error carries one.
    const status = fieldsOf(err).status;
    // A REFUSAL IS NOT AN OUTAGE. A retired model id, a setting the model rejects, a bad key: each fails
    // identically every time, so "try again in a moment" would send the admin round a retry that cannot
    // work. 408/409/429 are the 4xx the SDK retries, below.
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500 && ![408, 409, 429].includes(status)) {
        return `The AI service refused the request (HTTP ${status}), so trying again will not help — the function log says why`;
    }
    return 'Could not reach the AI service — please try again in a moment';
}

/**
 * Ask the model for the roster, and read its JSON (`extractAIJson`: unvalidated — each layer after checks what
 * it reads) — or the sentence for the admin when there is no answer to read.
 * @param {ReturnType<typeof buildCellTable>} cellTable @param {string} pdfBase64 @param {string[]} names
 * @param {number} receivedAt  when the request arrived: the deadline counts from there (PARSE_MODEL_DEADLINE_MS)
 * @returns {Promise<{ parsed?: any, error?: string }>}  one of the two
 */
async function askModel(cellTable, pdfBase64, names, receivedAt) {
    /** @type {AbortSignal|null} */
    let deadline = null;
    try {
        const { Anthropic } = require('@anthropic-ai/sdk'); // M8: lazy-loaded here only
        const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
        // ONE deadline for the whole call. The SDK checks the signal before each attempt, during
        // it, and in its sleeps between retries, so quick failures are still retried — inside it.
        deadline = AbortSignal.timeout(Math.max(1_000, PARSE_MODEL_DEADLINE_MS - (Date.now() - receivedAt)));

        // HOW the model is asked (which model, thinking off, the effort) is MODEL_REQUEST in
        // roster-prompt.js, with its reasons; index-endpoints.test.mjs pins it through this call.
        // On the PDF path the document itself, so the model reads the table's visual layout — extracting
        // text first destroys the table and misaligns day columns. The geometry path sends NO document
        // block: the cells are the input, already placed, so attaching the PDF would put the thing the
        // model must not re-read back in front of it.
        /** @type {import('@anthropic-ai/sdk/resources/messages').ContentBlockParam[]} */
        const content = cellTable.usable
            ? [{ type: 'text', text: buildCellPrompt(cellTable.rows) }]
            : [
                { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
                { type: 'text', text: buildPdfPrompt(names) },
            ];
        const message = await client.messages.create(
            { ...MODEL_REQUEST, messages: [{ role: 'user', content }] }, { signal: deadline });

        // A decline is an HTTP 200 with no text. Reported as one: DECLINED_ERROR says why.
        if (message.stop_reason === 'refusal') {
            console.error('[parseRosterPDF] The model declined:', message.stop_details?.category || 'no category');
            return { error: DECLINED_ERROR };
        }

        // The first TEXT block, not content[0]: a leading non-text block (e.g. thinking) would
        // yield '' and a spurious "unreadable response" 502.
        const responseText = (message.content.find(b => b.type === 'text') || {}).text || '';
        console.log(`[parseRosterPDF] Claude response length: ${responseText.length}`);

        // Extract the JSON object robustly — strips any preamble, fences, or trailing text.
        return { parsed: extractAIJson(responseText) };
    } catch (err) {
        console.error('[parseRosterPDF] Claude AI call failed:', fieldsOf(err).message);
        return { error: modelFailure(err, !!deadline?.aborted) };
    }
}

/**
 * Why the model's answer cannot be used, before any cell of it is read — or null.
 * `columnHeaders` IS REQUIRED ONLY ON THE LEGACY PATH: `buildCellPrompt` asks only for `{ parsed }`,
 * so requiring headers would reject EVERY geometry-path upload. Never synthesised: a fabricated
 * ['Sun','Mon',…] would pass every check while standing for a table nobody read.
 * @param {any} parsed  the model's JSON @param {boolean} geometryPath @param {string[]} dates @returns {string|null}
 */
function answerProblem(parsed, geometryPath, dates) {
    if (!parsed || !Array.isArray(parsed.parsed)
        || (!geometryPath && !Array.isArray(parsed.columnHeaders))) return 'The AI returned an unexpected format — please try again';
    if (geometryPath) return null;
    // The server owns all date assignment. `columnDates` feeds the log line and nothing else —
    // `buildSafeEntries` assigns dates from the headers.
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
 * Cross-check status for the review UI: 'complete' — every member was checked against the column re-read;
 * 'partial' — some were; 'unavailable' — the AI omitted or garbled columnScan, so the independent check never
 * ran (fail-open must not be invisible).
 * `checked` is counted over safeEntries (= `total`), so the denominator must be `total` too — NOT the filtered
 * rows: mixing them lets a hallucinated row with strong column signal push the ratio to 'complete' while a real
 * member went unchecked.
 * 'not-applicable' on the GEOMETRY path: its prompt asks for no column re-read, and 'unavailable' would tell the
 * admin to double-check by hand exactly where the grid placed each day.
 * @param {{ checked: number, total: number }} stats @param {boolean} geometryPath
 */
function crossCheckStatus({ checked, total }, geometryPath) {
    if (geometryPath) return 'not-applicable';
    if (checked === 0) return 'unavailable';
    return checked >= total ? 'complete' : 'partial';
}

/**
 * POST /parseRosterPDF — from the roster upload card (operations-roster-upload.js). Sends the model the PDF,
 * or — where the PDF's drawn grid places every member (roster-geometry.js) — those cells already separated,
 * and returns each recognised member's shifts for the week. Writes NOTHING to Firestore.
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
 *     crossCheck, missingMembers, duplicateMembers, choices, geometry, geometryRefused,   // the review's evidence — each explained where it is sent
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
    },
    async (req, res) => {
        // The model call's deadline counts from here (PARSE_MODEL_DEADLINE_MS).
        const receivedAt = Date.now();

        // ---- Method check ----
        if (req.method !== 'POST') {
            res.status(405).json({ error: 'Method not allowed' });
            return;
        }

        // ---- Auth: an admin's Firebase ID token, checked for revocation (request-helpers.js) ----
        if (!(await requireAdmin(req, res, 'parseRosterPDF'))) return;

        // ---- Headers ----
        const weekEnding = headerText(req, 'x-week-ending').trim();
        const rosterType = headerText(req, 'x-roster-type').trim().toLowerCase();

        const badRequest = requestProblem(weekEnding, rosterType);
        if (badRequest) {
            res.status(400).json({ error: badRequest });
            return;
        }

        // ---- Read raw body ---- (size-capped before it is decoded, which could OOM the instance).
        const base64Content = await readRawBody(req, res, 'parseRosterPDF');
        if (base64Content === null) return;   // helper already sent the 413/400 response

        const upload = decodePdf(base64Content);
        if ('error' in upload) {
            res.status(upload.status).json({ error: upload.error });
            return;
        }
        console.log(`[parseRosterPDF] PDF size: ${upload.pdf.length} bytes`);

        // ---- Build the 7 dates for this week: dates[0] Sunday … dates[6] the Saturday weekEnding ----
        const dates = buildWeekDates(weekEnding);

        // ---- The staff names relevant to this roster type ----
        // Only this type's names, so the AI cannot match a CES name in a CEA document (or vice versa).
        // From functions/roster-members.json, generated by `npm run generate:roster-members`; held in
        // sync by sw-asset-check.test.mjs.
        /** @type {Record<string, unknown>} keyed by the header the caller sent, so any key may be asked */
        const STAFF_NAMES = rosterMembers;

        const relevantNames = STAFF_NAMES[rosterType];
        if (!Array.isArray(relevantNames) || relevantNames.length === 0) {
            res.status(400).json({ error: `No roster members found for type "${rosterType}" — re-run npm run generate:roster-members` });
            return;
        }

        // ---- The geometry read (roster-geometry.js) ----
        // AWAITED BEFORE THE MODEL, which is the whole of phase 2: when the PDF's drawn grid can place
        // every member this roster covers, the model is handed cells already separated and never
        // assigns a day at all. It cannot fail the request — `extractRosterGeometry` does not throw,
        // and `awaitGeometryWithin` bounds the wait, so an unreadable grid falls through to the path
        // below. The cost: well under a second per real roster, in front of a ~15s model call.
        const geometryPromise = extractRosterGeometry(upload.pdf);
        const geometryEarly = await awaitGeometryWithin(geometryPromise);
        const cellTable = buildCellTable(geometryEarly, relevantNames);
        const geometryPath = cellTable.usable;
        console.log(pathLine(cellTable, rosterType));

        // ---- The sheet's own week, from its printed heading: no model involved (roster-week-heading.js) ----
        // A whole week out is the one misplacement the day-drift layers cannot see. Refused here, before
        // the model is called (or below, if the wait gave up first); a sheet whose heading cannot be
        // read goes on as before, and is logged. Either way, nothing has been written.
        const refusedForWeek = (/** @type {import('./roster-geometry').RosterGeometry|null|undefined} */ geo) => {
            const check = checkSheetWeek(geo, weekEnding);
            console[check.status === 'match' ? 'log' : 'warn'](`[parseRosterPDF] ${check.note}`);
            if (check.status === 'mismatch') res.status(409).json({ error: check.message, sheetWeekEnding: check.sheetWeek });
            return check.status === 'mismatch';
        };
        if (refusedForWeek(geometryEarly)) return;

        // ---- Ask the model, and check the answer's shape ----
        const answer = await askModel(cellTable, upload.base64, relevantNames, receivedAt);
        const answerError = answer.error ?? answerProblem(answer.parsed, geometryPath, dates);
        if (answerError !== null) {
            res.status(502).json({ error: answerError });
            return;
        }
        const { parsed } = answer;

        // ---- Build safe entries — map named day keys to dated shifts ----
        // A day the model did not report — or reported as BLANK — is resolved by COLUMN, not by a
        // blanket default: Sunday is uncontracted so its blank means a rest day, and every other
        // day goes to the review as unreadable.
        // The geometry path's keys are the full day names the cell table stamped on every cell, which
        // `headerToDayIndex` accepts exactly as it accepts "Sun"/"Mon".
        const headers = geometryPath ? CELL_DAY_LABELS : parsed.columnHeaders;
        const safeEntries = buildSafeEntries(parsed.parsed, headers, dates);
        // On the geometry path the server holds each cell's printed text, so an EMPTY read of a
        // filled cell is a question, not the day's default (the rule is in roster-prompt.js).
        if (geometryPath) reviewBlankReadsOfFilledCells(safeEntries, parsed.parsed, cellTable.rows, dates);
        // …and a REST DAY read for a weekday cell the grid shows EMPTY is a question too — a blank
        // weekday is never a rest day, and the witness cannot refuse one.
        if (geometryPath) reviewRestReadsOfEmptyCells(safeEntries, cellTable.rows, dates);

        if (safeEntries.length === 0) {
            res.status(502).json({ error: 'The AI found no recognisable staff members — check the roster type is correct and try again' });
            return;
        }

        // ---- Post-processing: cross-check the row read against the column scan ---- The GENERAL day-shift
        // defence: a suffix ±1-day realignment is repaired deterministically (two-source consensus); any
        // other disagreement becomes a skip-only UNREADABLE cell. Fails open without columnScan. ⚠️ MUST run
        // BEFORE the Sunday corrections: a lazily copied columnScan mirrors the raw row read and, run after,
        // would REVERSE a correct Case-A repair (see the helper's JSDoc).
        // NEITHER SCAN IS READ ON THE GEOMETRY PATH: both repairs MOVE a cell to another day, on a week whose
        // days the grid already placed — the drift the path removes.
        const columnScan = geometryPath ? undefined : parsed.columnScan;
        const sundayScan = geometryPath ? undefined : parsed.sundayScan;
        const _ccStats = applyColumnScanCrossCheck(safeEntries, columnScan, parsed.columnHeaders, dates);

        // ---- Post-processing: validate Sunday values using sundayScan ----
        // Catches blank-misread-as-Monday (Case A) and RDW-stripped (Case B).
        // The geometry path has a Sunday column BY CONSTRUCTION, and its `sundayScan` is withheld
        // above, so the correction returns at once there (and `parsed.columnHeaders` is never read).
        // Through headerToDayIndex, the one header rule every layer uses (import-server-3): an exact
        // "sun"/"sunday" test would switch the repair off for a dated header ("Sun 30/08").
        const hasSundayColumn = geometryPath
            || parsed.columnHeaders.some((/** @type {unknown} */ h) => headerToDayIndex(h) === 0);
        // A Sunday it cannot repair is left for the grid below and settled after it (roster-sunday-repair.js).
        // The cross-check's picks go in too: a row the repair moves takes its picks with it.
        const disputedSundays = applySundayScanCorrections(safeEntries, sundayScan, hasSundayColumn, dates, _ccStats.choices);

        // DO NOT send an unmarked plain-time Sunday to review: real rosters never mark a worked Sunday
        // (21 worked Sundays across three sheets, none marked; all 10 RDW markers on Mon–Sat), and such
        // a rule would feed the client's circuit breaker an UNKNOWN where the strongest drift evidence
        // is (.claude/rules/roster-import.md; experiments/roster-pdf-geometry/).

        // ---- THE FINAL GATE: the PDF's own grid (roster-geometry.js — ROADMAP "Roster import", phase 1)
        // ---- Runs LAST, on the repaired row; the only check not from the model. A claim in a physically
        // EMPTY cell is REFUSED (UNREADABLE, row reported for unticking); it only ever turns a value into
        // UNKNOWN, so it cannot reverse a repair. Fails open, and says so in the response — a fail-open the
        // admin cannot see is no defence. BOUNDED (`awaitGeometryWithin`): a timeout is
        // `status: 'unavailable'`, stated on the review.
        // ASK AGAIN IF THE EARLY WAIT GAVE UP, AND ONLY THEN: a timed-out early wait is the fail-open
        // `wait-timeout` object while extraction still runs, and reusing it would lose both the geometry
        // path and the witness on a slow PDF. Re-asked now, it has had the model call's seconds too
        // (`settledGeometry`).
        // The witness still runs on the geometry path, where it should refuse NOTHING; a refusal there would
        // mean the halves disagree — worth hearing.
        const geometry = await settledGeometry(geometryEarly, geometryPromise);
        // An early wait that gave up read no heading either, so the sheet's week is asked again too.
        if (geometry !== geometryEarly && refusedForWeek(geometry)) return;
        const geoStats = applyGeometryWitness(safeEntries, geometry, dates);
        settleDisputedSundays(safeEntries, disputedSundays, geoStats, dates, sundayScan);
        logWitness(geoStats, geometry.reason);

        // ---- Filter to known staff names only ----
        // The AI could hallucinate a name not in the prompt list.
        const knownNamesSet = new Set(relevantNames);
        const filteredEntries = safeEntries.filter(e => knownNamesSet.has(e.memberName));
        if (filteredEntries.length < safeEntries.length) {
            const dropped = safeEntries.filter(e => !knownNamesSet.has(e.memberName)).map(e => e.memberName);
            console.warn(`[parseRosterPDF] Dropped ${dropped.length} unknown member(s): ${dropped.join(', ')}`);
        }

        if (filteredEntries.length === 0) {
            // Every entry was a hallucinated name: success would show a blank review table as if the
            // roster were empty, so it is a parse failure.
            res.status(502).json({ error: 'The AI returned only unrecognised names — check the roster type is correct and try again' });
            return;
        }

        console.log(`[parseRosterPDF] Returning ${filteredEntries.length} parsed members for week ${weekEnding}`);

        // ---- Detect roster members ENTIRELY ABSENT from the AI output ----
        // The REVERSE of the hallucinated-name filter: a known member the AI never emitted a row for is
        // invisible in the review table. It can also be a legitimate absence (a leaver, a new starter,
        // someone printed on a different page), so this is ADVISORY: the admin judges against the PDF.
        const returnedNames = new Set(filteredEntries.map(e => e.memberName));
        const missingMembers = relevantNames.filter(n => !returnedNames.has(n));
        if (missingMembers.length) console.warn(`[parseRosterPDF] ${missingMembers.length} roster member(s) absent from the AI output: ${missingMembers.join(', ')}`);

        const crossCheck = crossCheckStatus(_ccStats, geometryPath);
        if (crossCheck !== 'complete' && crossCheck !== 'not-applicable') console.warn(`[parseRosterPDF] column cross-check ${crossCheck}: ${_ccStats.checked}/${_ccStats.total} members covered`);

        res.status(200).json({
            weekEnding,
            rosterType,
            dates,
            crossCheck,
            missingMembers,
            // …and each one the model listed MORE THAN ONCE: one row stood, and the rest were skipped.
            duplicateMembers: repeatedMembers(parsed.parsed, relevantNames),
            // The two candidate values for each cell the cross-check flagged, offered as a pick. Keyed
            // "memberName|date"; keys for names filtered out above are never looked up.
            choices: _ccStats.choices || {},
            // The PDF's own grid: whether the witness ran, and which rows it refused. A refused row
            // starts unticked in the review — roster-alignment.js folds these names in beside the
            // base-roster drift, ONE wiring for "this row is a day out" — and its cells are already
            // UNREADABLE in `parsed`.
            // COUNTED OVER THE ROWS THE ADMIN WILL SEE: a hallucinated name has no physical row, so it
            // can only be `unmatched`, and would turn a fully-checked review into a "1 of 2" banner.
            // `geometryCoverage` argues why recounting here is not the denominator mixing the
            // cross-check above avoids.
            geometry: { ...geometryCoverage(geoStats, filteredEntries.map(e => e.memberName)),
                pagesRead: geometry.pagesRead, pagesRejected: geometry.pagesRejected },
            // …only for rows that survived the name filter above: a hallucinated name the witness
            // happened to refuse is not on the review and must not be counted by its breaker.
            geometryRefused: geoStats.refused.map(r => r.memberName).filter(n => knownNamesSet.has(n)),
            parsed: filteredEntries,
        });
    }
);

// ── Firebase Auth account setup ── the ACCOUNT-AND-CREDENTIAL domain, ./auth-endpoints.js.
Object.assign(exports, buildAuthEndpoints({
    VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL, ADMIN_FUNCTION_ORIGINS,
}));


