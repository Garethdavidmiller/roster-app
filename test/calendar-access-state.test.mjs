// @lane unit
/**
 * calendar-access-state.test.mjs — whether Calendar access is held, kept ONCE (Calendar step 2, v25.74).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-access-state.test.mjs   (part of `test:unit`)
 *
 * ── WHAT THIS FILE IS FOR ───────────────────────────────────────────────────────────────────────
 *
 * Until v25.74 the roster reads and the three documents each had a flag of their own, and the
 * Calendar's coordinator set the pair by hand: on a grant, and again on each way access is lost
 * mid-session. Nothing was wrong with any copy. What nothing protected was the COPYING — a new way
 * of losing access that shut one gate and forgot the other leaves this device's saved copy of fifty
 * colleagues' leave and absence readable behind the lock card, and no server rule can see a cache
 * read. The two gates now ask one module instead, and this file is the proof of what that buys.
 *
 * Two halves:
 *   · THE STATE ITSELF — shut as loaded, opened by a literal `true` only, written before anybody is
 *     told, and every `true` a grant.
 *   · THE TWO GATES BESIDE IT — `calendar-overrides.js` and `calendar-doc-access.js` are loaded for
 *     REAL and driven through the one write. At no step may they disagree, and a refused read must
 *     shut the documents with nothing to copy the fact across.
 *
 * ONE WRITE, ONE NAME. Until then each gate also exported the write under a name of its
 * own, `setOverrideAccess` and `setDocumentAccess`, kept so their older tests could stay untouched
 * while the copies were removed. Both are gone, with the six tests here that proved the three names
 * were one write; the scan at the foot now fails if either comes back, or if a gate is ever given a
 * way to OPEN access.
 *
 * Firestore is mocked so the reads can be COUNTED: a gate that returned early but still issued the
 * query would be invisible to any assertion on a return value (calendar-access-gate.test.mjs says
 * the same, and pins the roster gate one read at a time).
 *
 * The coordinator (`calendar-app.js`) cannot be loaded here, so its three lines of wiring are pinned
 * from the SOURCE at the foot, and walked in a real browser by e2e/calendar-access.spec.js.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { publicNames } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');

/** @type {{ server: number, cache: number, serverError: any }} */
const calls = { server: 0, cache: 0, serverError: null };

mock.module('../firebase-client.js', {
    namedExports: {
        db: {},
        collection: () => ({}),
        query: (/** @type {any[]} */ ...a) => ({ a }),
        where: () => ({}),
        getDocs: async () => { calls.server++; const err = calls.serverError; if (err) throw err; return _snap(); },
        getDocsFromCache: async () => { calls.cache++; return _snap(); },
        COLLECTIONS: { overrides: 'overrides' },
    },
});
function _snap() { return { size: 0, empty: true, forEach: () => {}, docs: [] }; }

const { hasCalendarAccess, grantNumber, setCalendarAccess, onCalendarAccess } = await import('../calendar-access-state.js');
const {
    hasOverrideAccess, setOverrideAccessLostHandler, ensureOverridesCached,
    clearFetchedMonth, monthKey, issueReadTicket, answerStillWanted,
} = await import('../calendar-overrides.js');
const { hasDocumentAccess, onDocumentAccess, documentAccess, _clearDocumentSubscribersForTests }
    = await import('../calendar-doc-access.js');
const { knowledgeOf, forget } = await import('../calendar-data-state.js');

// Read AT IMPORT, before any test and before any reset can run: the value a real page gets, because
// nothing in the app resets the state. Every reader the app has is sampled, since each is a separate
// expression and any one of them could be the one that answers `true`.
const AT_LOAD = {
    state: hasCalendarAccess(), roster: hasOverrideAccess(), documents: hasDocumentAccess(),
    handle: documentAccess.has(), grant: grantNumber(),
};

/** What each reader says, as one comparable value. */
const answers = () => ({ state: hasCalendarAccess(), roster: hasOverrideAccess(), documents: hasDocumentAccess(), handle: documentAccess.has() });
const ALL = (/** @type {boolean} */ v) => ({ state: v, roster: v, documents: v, handle: v });

/** Listeners this file added, taken off again so no test hears the next one's writes. */
/** @type {(() => void)[]} */ let offs = [];
const listen = (/** @type {(w: { open: boolean, changed: boolean }) => void} */ fn) => { offs.push(onCalendarAccess(fn)); };

beforeEach(() => {
    for (const off of offs) off();
    offs = [];
    _clearDocumentSubscribersForTests();   // the documents' subscribers go first, so none hears the shut
    setCalendarAccess(false);
    setOverrideAccessLostHandler(null);
    calls.server = 0; calls.cache = 0; calls.serverError = null;
    for (let m = 0; m < 12; m++) clearFetchedMonth(monthKey(2031, m));
    forget();
});

// ── THE STATE ITSELF ────────────────────────────────────────────────────────────────────────────

describe('the one copy: shut until a literal true', () => {
    test('SHUT AS LOADED — through every reader, before anything could have reset it', () => {
        // The default is the security property. A module that loaded open would have a locked
        // Calendar serving the local cache from its first line, and every test below would still
        // pass, because each starts from a reset.
        assert.deepEqual({ state: AT_LOAD.state, roster: AT_LOAD.roster, documents: AT_LOAD.documents, handle: AT_LOAD.handle },
            ALL(false), 'a gate answered open on a freshly loaded page');
        assert.equal(AT_LOAD.grant, 0, 'a grant was counted before anything granted');
    });

    test('only a literal true opens it', () => {
        for (const v of ['yes', 1, {}, [], 'true', 'G. Miller']) {
            setCalendarAccess(/** @type {any} */ (v));
            assert.deepEqual(answers(), ALL(false), `${JSON.stringify(v)} opened a gate`);
        }
        setCalendarAccess(true);
        assert.deepEqual(answers(), ALL(true));
    });

    test('every true is a GRANT, even over a Calendar already open; a shut is not one', () => {
        const g0 = grantNumber();
        setCalendarAccess(true);
        assert.equal(grantNumber(), g0 + 1);
        setCalendarAccess(true);   // a second grant with no lock between: a new number all the same
        assert.equal(grantNumber(), g0 + 2, 'a grant over an open Calendar kept the old number — reads still out would settle its months');
        setCalendarAccess(false);
        setCalendarAccess(false);
        assert.equal(grantNumber(), g0 + 2, 'losing access counted as a grant');
    });
});

describe('the one copy: who is told, and when', () => {
    test('listeners hear EVERY write, and `changed` only when the answer moved', () => {
        /** @type {string[]} */ const heard = [];
        listen(({ open, changed }) => heard.push(`${open ? 'open' : 'shut'}${changed ? '*' : ''}`));
        setCalendarAccess(false);   // already shut
        setCalendarAccess(true);
        setCalendarAccess(true);    // a grant over an open Calendar
        setCalendarAccess(false);
        setCalendarAccess(false);
        assert.deepEqual(heard, ['shut', 'open*', 'open', 'shut*', 'shut']);
    });

    test('WRITTEN BEFORE ANYONE IS TOLD — a listener reading through either gate finds the new answer', () => {
        // The order is the property. Told first, a listener that repaints on a loss would read through
        // a gate still open, and one that repaints on a grant through a gate still shut — which claims
        // nothing and leaves the month on "Checking this month" for the session.
        /** @type {any[]} */ const seen = [];
        listen(({ open }) => seen.push({ told: open, ...answers(), grant: grantNumber() }));
        const g0 = grantNumber();
        setCalendarAccess(true);
        setCalendarAccess(false);
        assert.deepEqual(seen, [
            { told: true,  ...ALL(true),  grant: g0 + 1 },
            { told: false, ...ALL(false), grant: g0 + 1 },
        ]);
    });

    test('a listener that throws does not stop the next hearing that access is GONE', () => {
        /** @type {boolean[]} */ const heard = [];
        const errs = []; const orig = console.error; console.error = (...a) => errs.push(a);
        try {
            listen(() => { throw new Error('boom'); });
            listen(({ open }) => heard.push(open));
            setCalendarAccess(true);
            setCalendarAccess(false);
        } finally { console.error = orig; }
        assert.deepEqual(heard, [true, false], 'whatever sits behind the broken listener must still lock');
        assert.equal(hasCalendarAccess(), false, 'a throwing listener left the state open');
        assert.equal(errs.length, 2, 'the failure was swallowed without a word');
    });

    test('unsubscribing stops the news', () => {
        let n = 0;
        const off = onCalendarAccess(() => { n++; });
        setCalendarAccess(true);
        off();
        setCalendarAccess(false);
        assert.equal(n, 1);
    });
});

// ── THE TWO GATES BESIDE IT ─────────────────────────────────────────────────────────────────────

describe('the roster gate and the document gate cannot disagree', () => {
    test('one answer after every write', () => {
        // The fault the one copy removes: two flags, each right, set by hand in two places. Opened
        // and shut, each twice over, with a grant over an open Calendar and a shut over a shut one.
        for (const open of [true, true, false, false, true, false]) {
            setCalendarAccess(open);
            assert.deepEqual(answers(), ALL(open), `after setCalendarAccess(${open}) the gates gave different answers`);
        }
    });

    test('a REFUSED month read shuts the documents too — with nothing to copy it across', async () => {
        // The route that mattered. A read refused for access shuts as it notices; before
        // v25.74 that shut the ROSTER reads only, and the documents stayed open unless the
        // coordinator's wrapper remembered them. Here there is no coordinator at all.
        setCalendarAccess(true);
        // A month read while access held, so there is something to forget: a month still known `authoritative`
        // after the session lost its right to read it is drawn as current the moment anything re-renders it.
        await ensureOverridesCached(2031, 2, () => {});
        assert.equal(knowledgeOf(monthKey(2031, 2)), 'authoritative', 'guard: the earlier month must be known first');
        /** @type {boolean[]} */ const docsHeard = [];
        onDocumentAccess(open => docsHeard.push(open));
        /** @type {any[]} */ const atHandler = [];
        setOverrideAccessLostHandler(() => atHandler.push(answers()));
        calls.serverError = Object.assign(new Error('denied'), { code: 'permission-denied' });

        await ensureOverridesCached(2031, 3, () => {});

        assert.deepEqual(answers(), ALL(false), 'a gate stayed open after the read was refused');
        assert.deepEqual(docsHeard, [false], 'the documents were not told to lock');
        // SHUT BEFORE THE CARD. The handler is what puts the lock card up, so everything must
        // already be shut when it is called — never a card over a gate still open.
        assert.deepEqual(atHandler, [ALL(false)], 'the handler ran with a gate still open behind the card it puts up');
        assert.equal(knowledgeOf(monthKey(2031, 2)), 'unknown', 'a month read under the lost access is still known');
    });

    test('an ordinary network failure shuts NEITHER, and is not an access loss', async () => {
        // An offline blip keeps the last-good calendar and the retry chip; re-locking on it would demand a
        // sign-in from someone whose sign-in is fine — a loop nobody can win.
        setCalendarAccess(true);
        let lost = 0;
        setOverrideAccessLostHandler(() => { lost++; });
        calls.serverError = Object.assign(new Error('offline'), { code: 'unavailable' });
        const orig = console.error; console.error = () => {};
        try { await ensureOverridesCached(2031, 4, () => {}); } finally { console.error = orig; }
        assert.deepEqual(answers(), ALL(true), 'a network blip locked the Calendar');
        assert.equal(lost, 0, 'a network failure was treated as an access failure');
    });

    test('a second grant over an OPEN Calendar: the roster reads start afresh, the documents are not told again', async () => {
        // The two halves want different things, which is why one flag could not serve both. A month
        // claimed under one grant must be read again under the next; a Huddle subscription already
        // listening must NOT be attached a second time.
        let docsTold = 0;
        onDocumentAccess(() => { docsTold++; });
        setCalendarAccess(true);
        await ensureOverridesCached(2031, 5, () => {});
        assert.equal(calls.server, 1, 'guard: the month must have been read once');
        const stale = issueReadTicket();

        setCalendarAccess(true);

        assert.equal(docsTold, 1, 'the documents were told about a grant that changed nothing for them');
        assert.equal(answerStillWanted(stale), false, 'a read issued under the earlier grant is still wanted under the new one');
        await ensureOverridesCached(2031, 5, () => {});
        assert.equal(calls.server, 2, 'the month stayed claimed across the grant — it would never be read again');
    });

    test('a read\'s ticket carries the grant number the STATE holds', () => {
        setCalendarAccess(true);
        const t = issueReadTicket();
        assert.equal(t.grant, grantNumber());
        assert.equal(answerStillWanted(t), true);
        setCalendarAccess(false);
        assert.equal(answerStillWanted(t), false, 'an answer was still wanted after access was shut');
    });

    test('a shut forgets what every month was known to be', async () => {
        setCalendarAccess(true);
        await ensureOverridesCached(2031, 6, () => {});
        assert.equal(knowledgeOf(monthKey(2031, 6)), 'authoritative', 'guard: the month must be known first');
        setCalendarAccess(false);
        assert.equal(knowledgeOf(monthKey(2031, 6)), 'unknown', 'a month read under the lost access is still known — the next grant would draw it as current');
    });
});

// ── WHERE THE WRITE LIVES, AND WHAT THE COORDINATOR NO LONGER DOES (from the source) ─────────────
//
// `calendar-app.js` builds the whole page at module scope and cannot be loaded here, so these read
// it. That is weaker than running it, and e2e/calendar-access.spec.js is what runs it — but the browser
// suite cannot say "nobody else writes this", and that is the half that keeps the next route honest.

/** Source with comments removed, so a name in prose is not counted as a call. */
const code = (/** @type {string} */ f) => publicNames(read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, ''));

/** The app's own top-level modules: what a page can actually load. */
const APP_MODULES = readdirSync(new URL('./', REPO_ROOT_URL))
    .filter(f => f.endsWith('.js') && !f.endsWith('.config.js'));

describe('the write has two homes, and neither the coordinator nor the document gate is one', () => {
    test('guard: the scan reads real modules', () => {
        assert.ok(APP_MODULES.length > 100, `only ${APP_MODULES.length} modules found — the scan is wrong`);
        assert.ok(APP_MODULES.includes('calendar-app.js') && APP_MODULES.includes('calendar-access-state.js'));
        assert.match(code('calendar-access.js'), /setCalendarAccess\(true\)/, 'guard: the comment stripper must leave code alone');
    });

    /** Every call of the one write in a module, as written: `setCalendarAccess(true)`, … */
    const writes = (/** @type {string} */ f) => [...code(f).matchAll(/\bsetCalendarAccess\s*\(([^)]*)\)/g)].map(m => `setCalendarAccess(${m[1].trim()})`);

    test('only the access layer and the roster gate write the state', () => {
        const writers = APP_MODULES.filter(f => f !== 'calendar-access-state.js' && writes(f).length).sort();
        assert.deepEqual(writers, ['calendar-access.js', 'calendar-overrides.js'],
            'a new module writes Calendar access — a grant or a loss has ONE call each (calendar-access.js), and anything else listens');
    });

    test('every write is a LITERAL: one grant and one shut in the access layer, one shut in the roster gate', () => {
        // What the list above cannot say. A gate that could OPEN access is a way round the sign-in
        // inside the module that backs the sign-in up; and a write handed a variable is the alias
        // coming back — `function setSomething(v) { setCalendarAccess(v); }`. So the calls are
        // counted as written. The roster gate has exactly one, and it shuts.
        assert.deepEqual(writes('calendar-access.js').sort(), ['setCalendarAccess(false)', 'setCalendarAccess(true)'],
            'the access layer no longer has exactly one grant (`grant`) and one shut (`handleAccessLost`)');
        assert.deepEqual(writes('calendar-overrides.js'), ['setCalendarAccess(false)'],
            'the roster gate may only SHUT, once, where a read is refused because access has gone');
    });

    test('ONE NAME: neither gate has a writer of its own', () => {
        // Each had one until v25.76 — `setOverrideAccess`, `setDocumentAccess` — and a second name
        // reads as a narrower act than it is: "shut the documents" locked the whole Calendar.
        for (const name of ['setOverrideAccess', 'setDocumentAccess']) {
            const users = APP_MODULES.filter(f => new RegExp(`\\b${name}\\b`).test(code(f)));
            assert.deepEqual(users, [], `${name} is back — access is written through the state's own name, once`);
        }
        // And nothing re-exports the write under its own name either. (An alias that WRAPS it — a
        // function handing its argument on — is the previous test's to catch: that call is not a
        // literal, and in any other module it is a new writer.)
        for (const f of APP_MODULES.filter(m => m !== 'calendar-access-state.js')) {
            assert.doesNotMatch(code(f), /export\s*\{[^}]*\bsetCalendarAccess\b/, `${f} re-exports the write`);
        }
        // The document gate cannot write at all: it imports the read and the listen, nothing more.
        const fromState = (code('calendar-doc-access.js').match(/import\s*\{([^}]*)\}\s*from\s*'\.\/calendar-access-state\.js'/) || ['', ''])[1]
            .split(',').map(s => s.trim()).filter(Boolean).sort();
        assert.deepEqual(fromState, ['hasCalendarAccess', 'onCalendarAccess'],
            'the document gate imports something other than the read and the listen — it must not be able to write the state');
    });

    test('the coordinator ends BOTH ways of losing access in the one call, wired before access is decided', () => {
        const app = code('calendar-app.js');
        assert.match(app, /^\s*onAccessLost: handleAccessLost,$/m,
            'the first load\'s lost-access route no longer ends in handleAccessLost alone');
        assert.match(app, /^setOverrideAccessLostHandler\(handleAccessLost\);$/m,
            'a refused month read no longer reaches handleAccessLost — or is wired inside a function, so it can be missing when a read is refused');
        assert.ok(app.indexOf('setOverrideAccessLostHandler(handleAccessLost);') < app.indexOf('initCalendarAccess({'),
            'the lost-access handler is wired after access is decided');
        // The member's stored copy is the coordinator's own, and it follows the state.
        assert.match(app, /^onCalendarAccess\(\(\{ open[^}]*\}\) => \{ if \(!\w+\) clearSnapshot\(\); \}\);$/m,
            'a Calendar that has lost access no longer clears the member\'s stored copy');
    });

    // The viewers' `accessDecided` (calendar audit 1-1, 18 Dec 2026): settled by an ANSWER — the grant or a refusal — and
    // never by the boot's own end, which is 'none' for no answer too; e2e/calendar-access.spec.js runs it ("no connection:
    // a cold Circular link…"). This holds the half a browser run cannot name: nothing else settles it.
    test('the document viewers are told at a grant or a refusal, never at the boot\'s own end', () => {
        const app = code('calendar-app.js');
        const race = /const (\w+) = Promise\.race\(\[calendarAccessReady, new Promise\((\w+) => \{ (\w+) = \(\) => \2\(undefined\); \}\)\]\);/.exec(app);
        assert.ok(race, 'the viewers\' answer is no longer the grant or the refusal');
        const [, decided, , answeredNo] = race;
        for (const viewer of ['initHuddleViewer', 'initDocViewer']) {
            const given = new RegExp(`\\b${viewer}\\(\\{[^}]*\\baccessDecided(?:: (\\w+))?\\b`).exec(app);
            assert.equal(given && (given[1] ?? 'accessDecided'), decided, `${viewer} is not handed that answer`);
        }
        assert.match(app, new RegExp(`\\bonRefused: \\(\\) => \\{[^}]*\\b${answeredNo}\\(\\);`), 'a refusal no longer tells the viewers');
        assert.match(app, /\bonRefused: \(\) => \{[^}]*\bclearSnapshot\(\);/, 'a refusal no longer deletes the stored copy');
        assert.equal([...app.matchAll(new RegExp(`\\b${answeredNo}\\(\\)`, 'g'))].length, 2, 'something else settles the viewers\' answer (only a refusal and a boot that threw may)');
        assert.doesNotMatch(app, /initCalendarAccess\(\{[\s\S]*?\n\}\)\.then\(/, 'the boot\'s own end settles something again — it is no answer as well as a refusal');
    });

    test('neither gate, nor the state, depends on the sign-in code', () => {
        // The gates back the access layer UP: a way round the sign-in must not open them, and they
        // must load in Node without Firebase's auth. So the state imports nothing, the document gate
        // imports only the state, and the roster gate reaches neither the access layer nor the session.
        const imports = (/** @type {string} */ f) => [...code(f).matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(m => m[1]);
        assert.deepEqual(imports('calendar-access-state.js'), []);
        assert.doesNotMatch(code('calendar-access-state.js'), /\bimport\b/);
        assert.deepEqual(imports('calendar-doc-access.js'), ['calendar-access-state.js']);
        const seen = new Set(), queue = ['calendar-overrides.js'];
        while (queue.length) {
            const f = /** @type {string} */ (queue.shift());
            if (seen.has(f)) continue;
            seen.add(f);
            queue.push(...imports(f));
        }
        assert.ok(seen.has('calendar-access-state.js') && seen.has('calendar-data-state.js'), 'guard: the walk must follow imports');
        for (const banned of ['calendar-access.js', 'calendar-lock-cards.js', 'session.js', 'login-overlay.js']) {
            assert.ok(!seen.has(banned), `calendar-overrides.js now reaches ${banned} — the gate depends on the code it backs up`);
        }
    });
});
