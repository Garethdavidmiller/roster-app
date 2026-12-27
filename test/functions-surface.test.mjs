// @lane functions
/**
 * functions-surface.test.mjs — the deploy surface of functions/index.js, pinned.
 * Run with: npm run test:functions   (not part of `npm test` — it loads firebase-admin and
 * firebase-functions from functions/node_modules, which the plain unit environment may not have).
 *
 * WHY. Firebase discovers Cloud Functions from index.js's EXPORTS: a re-export dropped during a
 * refactor does not fail any parse or unit check — it DELETES the function on the next deploy,
 * and the first sign is a staff-facing 404 (or a silent stop, for a scheduled function nobody
 * calls). The v20.55 domain split moved nine of the eleven endpoints into ./documents.js and
 * ./auth-endpoints.js behind factory builders, so the wiring in index.js is now the only thing
 * standing between "refactored" and "undeployed" — exactly the class of seam this repo pins
 * statically (the push.js destructure check in sw-asset-check.test.mjs is the same idea one
 * level down).
 *
 * The list below is the deploy contract as of the split. Adding an endpoint should extend it —
 * that is a conscious act. Removing one should fail here first, in CI, rather than in production.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);

// The deployed functions. Order-insensitive; names are what `firebase deploy` sees.
const DEPLOY_SURFACE = [
    'ingestHuddle',
    // v24.16 — the short-lived document URL (owner decision, AUTH_AND_SESSIONS.md → "The document files (E6)"). A DEPLOYED function,
    // so it belongs in this list deliberately rather than by accident, which is what this guard is
    // for. It needs an IAM grant to work: see functions/documents.js's header.
    'getDocumentUrl',
    // v25.88 — new keys for the documents' permanent links, from Operations → Document links (owner,
    // 12 Nov 2026: ARCHITECTURE.md EXC-007). Admin only, and a preview unless asked.
    'rotateDocumentLinks',
    'onHuddleCreated',
    'onCircularCreated',
    'onNewsletterCreated',
    'sendPayReminderNotification',
    // v26.04 — the admin's Error Log notification, every fifteen minutes. SCHEDULED, so nothing calls it:
    // lost in a refactor, the admin would simply stop being told, which reads exactly like a quiet log.
    'sendErrorLogNotification',
    'watchSite',   // v31.18 — does the website load? Scheduled too, and just as quiet when lost.
    'parseRosterPDF',
    'setupRosterAuth',
    'resetMemberPassword',
    'requestPasswordReset',
    'issueRecoveryCode',   // the admin gives a one-time code, and the member uses it
    'redeemRecoveryCode',
    'getSignInStats',
    'getAccountSetupGaps',
    // NOT 'unlockCalendarViewer' — the retired staff PIN's exchange, deleted in the PIN's server release
    // (Nov 2026). The Functions deploy runs `--force`, so leaving the list deletes it from production.
    // NOT the Overtime functions (archived 4 Dec 2026; docs/archive/README.md): its six
    // endpoints went with the page, and its retention purge `purgeExpiredOvertimeWindows` at v29.75
    // (owner, 19 Dec 2026), the stored answers deleted by a temporary admin button (MAINTENANCE_CALENDAR.md).
];

test('functions/index.js exports exactly the deployed function surface', () => {
    // FUNCTIONS_EMULATOR silences the SDK's production-credential probing at load; the module's
    // top level only DEFINES endpoints (no network), so a plain require is safe and fast.
    process.env.FUNCTIONS_EMULATOR = 'true';
    const index = require('./functions/index.js');
    const got = Object.keys(index).sort();
    assert.deepEqual(got, [...DEPLOY_SURFACE].sort(),
        'functions/index.js exports drifted from the deploy contract. A missing name here is a ' +
        'function DELETED on the next deploy; an extra one is a new deployment nobody reviewed. ' +
        'If the change is intentional, update DEPLOY_SURFACE in the same commit.');
});

test('every exported endpoint is a defined function value, not undefined wiring', () => {
    // Object.assign(exports, buildX(deps)) with a builder that returned undefined for a key would
    // still put the KEY on exports — the name check above would pass while the deploy broke.
    const index = require('./functions/index.js');
    for (const name of DEPLOY_SURFACE) {
        assert.ok(index[name], `exports.${name} is ${String(index[name])} — the factory wiring lost it`);
    }
});

// ── WHAT STARTS EACH FUNCTION, AND HOW MANY RUN AT ONCE (audit, 24 Dec 2026) ────────────────────
// The handler tests call `.run()`, so none of them sees these options: a schedule set to once a year, or a document
// path with a letter missing, left every lane green while colleagues got no reminder and no Huddle notification.
// `maxInstances: 1` stops two checks of one kind overlapping only with `concurrency: 1`: one copy would take both.
const STARTED_BY = {
    sendPayReminderNotification: { schedule: '0 8 * * *', timeZone: 'Europe/London' },
    sendErrorLogNotification:    { schedule: '*/15 * * * *', timeZone: 'Europe/London', maxInstances: 1, concurrency: 1 },
    watchSite:                   { schedule: '7,37 * * * *', timeZone: 'Europe/London', maxInstances: 1, concurrency: 1 },
    onHuddleCreated:     { document: 'huddles/{date}' },
    onCircularCreated:   { document: 'circulars/{date}' },
    onNewsletterCreated: { document: 'newsletters/{date}' },
    ingestHuddle:   { memory: 512, concurrency: 1 },
    parseRosterPDF: { memory: 512, concurrency: 1 },
    requestPasswordReset: { maxInstances: 3 },
    redeemRecoveryCode:   { maxInstances: 3 },
};

test('each function is started, and limited, as it was designed to be', () => {
    const index = require('./functions/index.js');
    /** A limit left to the platform is not a number (the SDK holds a reset marker). @param {any} v */
    const set = (v) => (typeof v === 'number' ? v : undefined);
    for (const name of DEPLOY_SURFACE) {
        const e = index[name].__endpoint;
        const got = { schedule: e.scheduleTrigger?.schedule, timeZone: e.scheduleTrigger?.timeZone,
            document: e.eventTrigger?.eventFilterPathPatterns?.document,
            memory: set(e.availableMemoryMb), concurrency: set(e.concurrency), maxInstances: set(e.maxInstances) };
        assert.deepEqual(Object.fromEntries(Object.entries(got).filter(([, v]) => v !== undefined)),
            /** @type {any} */ (STARTED_BY)[name] ?? {}, `${name}: how it is started, or limited, changed`);
    }
    for (const [name, needs] of /** @type {[string, number][]} */ ([['watchSite', 120], ['rotateDocumentLinks', 300]])) {
        assert.ok(index[name].__endpoint.timeoutSeconds >= needs, `${name} can run past the default minute, and would be cut off part way`);
    }
});

// ── EVERY HANDLER THAT CAN PUSH DECLARES THE VAPID SECRET (Sep 2026 review) ─────────────────────
// A Cloud Function only sees a Secret Manager value if the secret is in its own `secrets` option;
// without it `VAPID_PRIVATE_KEY.value()` is '' in production, `setupWebPush` throws, and the handler's
// best-effort push catch swallows it. So a handler can ship with the push wired, tested with a mocked
// transport, and never send one — which is how `resetMemberPassword`'s "your password was reset"
// notice went out from v23.62 to nobody. The handler that reaches `setupWebPush` is found FROM THE
// SOURCE (through any helper, IN ANY FILE of functions/, to a fixpoint), and the secret is read from the
// deploy metadata the SDK attaches — the thing `firebase deploy` actually reads.
//
// ACROSS FILES (test audit, 22 Dec 2026): the reach was followed inside one file only, so a handler whose
// push lives in a module of its own was never found — the pay reminder (pay-reminder.js), the Error Log
// notification (error-log-notify.js) and ingestHuddle (which calls documents.js's sender). Each could lose
// its secret with this test green, and two of the three are SCHEDULED, so nothing else would have said.
// A helper is followed by its bare name, as every one of them is called; two helpers sharing a name in
// different files would only make this check ask for the secret once too often, never once too seldom.
test('every handler that reaches setupWebPush declares the VAPID_PRIVATE_KEY secret', async () => {
    process.env.FUNCTIONS_EMULATOR = 'true';
    const index = require('./functions/index.js');
    // A definition starts at the head of a line indented 0 or 4 (a builder's handlers sit at 4), and
    // runs to the next head indented no deeper than itself — so a column-0 helper keeps the
    // statements its own body declares at 4.
    const HEAD = /^( {0,4})(?:exports\.(\w+)\s*=|const (\w+)\s*=|(?:async )?function (\w+)\s*\()/gm;
    /** @type {{ name: string, body: string }[]} */ const defs = [];
    for (const f of readdirSync(new URL('./functions/', REPO_ROOT_URL)).filter(n => n.endsWith('.js'))) {
        const src = readFileSync(new URL(`./functions/${f}`, REPO_ROOT_URL), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        const heads = [...src.matchAll(HEAD)];
        heads.forEach((m, i) => {
            const end = heads.slice(i + 1).find(n => n[1].length <= m[1].length);
            // push.js's own definition of setupWebPush is the thing reached, not a caller of it.
            if (!(f === 'push.js' && m[4] === 'setupWebPush')) defs.push({ name: m[2] || m[3] || m[4], body: src.slice(m.index, end ? end.index : src.length) });
        });
    }
    const reaching = new Set(['setupWebPush']);
    const calls = (/** @type {string} */ body) => [...reaching].some(n => new RegExp(`(?<![\\w.$])${n}\\(`).test(body));
    for (let grew = true; grew;) {
        grew = false;
        for (const d of defs) if (!reaching.has(d.name) && calls(d.body)) { reaching.add(d.name); grew = true; }
    }
    const pushers = defs.filter(d => /=\s*on(?:Request|Schedule|Document\w+)\(/.test(d.body.slice(0, 120)) && calls(d.body)).map(d => d.name);
    // THE PREMISE, BY NAME: every handler that sends a push today. A count could be met by the wrong five; a
    // handler missing from what the scan found means the scan has gone blind to it, not that it stopped pushing.
    // A NEW pushing handler is found, and checked, without joining this list.
    for (const name of ['ingestHuddle', 'onHuddleCreated', 'onCircularCreated', 'onNewsletterCreated', 'sendPayReminderNotification',
        'sendErrorLogNotification', 'watchSite', 'resetMemberPassword', 'requestPasswordReset', 'redeemRecoveryCode']) {
        assert.ok(pushers.includes(name), `the scan no longer finds ${name} reaching setupWebPush — it is checking less than it says: ${pushers}`);
    }
    for (const name of pushers) {
        assert.ok(index[name], `${name} reaches setupWebPush but is not an exported function`);
        const keys = ((index[name].__endpoint || {}).secretEnvironmentVariables || []).map((/** @type {any} */ s) => s.key);
        assert.ok(keys.includes('VAPID_PRIVATE_KEY'),
            `${name} can send a push but does not declare secrets: [VAPID_PRIVATE_KEY] — in production the key reads as '' and every push it sends fails inside a best-effort catch`);
    }
});

// ── EVERY NAME THE BROWSER CALLS IS A NAME THAT IS DEPLOYED (25 Nov 2026) ───────────────────────
// The browser reaches a function by NAME, through `functionUrl(name)` (function-url.js) — the one
// address that was hand-written nine times. A function renamed or dropped on the server leaves the
// client calling an address that 404s, and nothing else fails until somebody presses that button. So
// every name is found statically: each `functionUrl('…')` literal in the app's own modules. A non-literal
// call fails, because a name this scan cannot see is a name it cannot check.
test('function-url-parity: every function the browser calls by name is in the deploy surface', async () => {
    const strip = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    /** @type {Map<string, string[]>} name → the files that call it */
    const called = new Map();
    const note = (/** @type {string} */ name, /** @type {string} */ file) => called.set(name, [...(called.get(name) || []), file]);
    const appModules = readdirSync(new URL('./', REPO_ROOT_URL)).filter(f => f.endsWith('.js') && f !== 'function-url.js');
    for (const f of appModules) {
        const src = strip(readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8'));
        for (const m of src.matchAll(/(?<![\w.$])functionUrl\(\s*([^)]*?)\s*\)/g)) {
            const lit = m[1].match(/^'(\w+)'$/);
            if (lit) { note(lit[1], f); continue; }
            assert.fail(`${f} calls functionUrl(${m[1]}) — pass the function's name as a string literal, so this test can check it is deployed`);
        }
    }
    // The scan must be seeing the calls, or it checks nothing: every caller function-url.js's header names.
    const files = new Set([...called.values()].flat());
    for (const f of ['account-calls.js', 'operations-account-setup.js', 'document-url.js', 'firebase-client.js',
        'operations-app.js', 'operations-doc-links.js']) {
        assert.ok(files.has(f), `no function name found in ${f} — the scan has gone blind there`);
    }
    const unknown = [...called].filter(([name]) => !DEPLOY_SURFACE.includes(name))
        .map(([name, by]) => `${name} (called by ${[...new Set(by)].join(', ')})`);
    assert.deepEqual(unknown, [], `the browser calls functions that are not deployed:\n  ${unknown.join('\n  ')}`);
    // And in the text AS WRITTEN, comments and all (test audit, 22 Dec 2026): the comment stripper above takes a
    // slash-star inside a STRING for a comment's opening, and everything up to the next comment's close then goes
    // unread — a call to an undeployed name sat there unseen. A name that is not deployed has no business in a
    // comment either.
    const written = appModules.flatMap(f => [...readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8').matchAll(/(?<![\w.$])functionUrl\(\s*'(\w+)'\s*\)/g)]
        .filter(m => !DEPLOY_SURFACE.includes(m[1])).map(m => `${m[1]} (${f})`));
    assert.deepEqual(written, [], `a module names a function that is not deployed: ${written.join(', ')}`);
});

test('function-url-parity: the address is written once, and names the region the functions deploy to', async () => {
    // Every app module, comments included — a second copy anywhere is the drift this module exists to end.
    const copies = readdirSync(new URL('./', REPO_ROOT_URL))
        .filter(f => f.endsWith('.js') && f !== 'function-url.js')
        .filter(f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8').includes('.cloudfunctions.net'));
    assert.deepEqual(copies, [], 'a Cloud Functions address is hand-written outside function-url.js — use functionUrl(name)');

    const { REGION } = require('./functions/region.js');
    const { FUNCTIONS_BASE } = await import(new URL('./function-url.js', REPO_ROOT_URL).href);
    assert.equal(FUNCTIONS_BASE, `https://${REGION}-myb-roster.cloudfunctions.net`,
        'function-url.js and functions/region.js name different regions — the browser would call where nothing is deployed');
    // And every function is deployed there — read from the deploy metadata `firebase deploy` reads.
    process.env.FUNCTIONS_EMULATOR = 'true';
    const index = require('./functions/index.js');
    for (const name of DEPLOY_SURFACE) {
        assert.deepEqual(index[name].__endpoint.region, [REGION], `${name} is not deployed to REGION`);
    }
});

// ── THE BROWSER'S MAMMOTH IS THE FILE ITS FINGERPRINT NAMES (25 Dec 2026) ────────────────────────
// `npm run generate:copies` moves huddle.js's URL to a new Mammoth, and cannot move the `integrity` beside it. Left behind,
// the browser refuses the script and every Word Huddle is offered as a download, with every check green: no lane here
// reaches the CDN. It serves the npm package's own file, which this install holds, so the two are compared without it.
test('huddle.js\'s fingerprint is that of the Mammoth functions/package.json pins', () => {
    const { mammoth: pinned } = JSON.parse(readFileSync(new URL('functions/package.json', REPO_ROOT_URL), 'utf8')).dependencies;
    const at = new URL('functions/node_modules/mammoth/', REPO_ROOT_URL);
    assert.equal(JSON.parse(readFileSync(new URL('package.json', at), 'utf8')).version, pinned,
        'functions/node_modules holds another Mammoth than functions/package.json pins — run: npm ci --prefix functions');
    const integrity = `sha384-${createHash('sha384').update(readFileSync(new URL('mammoth.browser.min.js', at))).digest('base64')}`;
    const loader = readFileSync(new URL('huddle.js', REPO_ROOT_URL), 'utf8');
    assert.ok(loader.includes(`/npm/mammoth@${pinned}/mammoth.browser.min.js'`), 'premise: this is the file huddle.js loads');
    assert.ok(loader.includes(`sc.integrity   = '${integrity}';`),
        `huddle.js carries the fingerprint of another Mammoth than ${pinned}, so the browser will refuse it — run: node scripts/generate-sri.mjs --apply`);
});
